import { readIfAllowed } from './api.ts';
import type { ProxmoxLab } from './options.ts';
import { compareVersions } from './versions.ts';

interface Entry {
  version: string;
  distributions: string;
  changes: string;
}
interface Changes {
  packages: { package: string; 'old-version'?: string; 'new-version'?: string }[];
  entries: Entry[];
}
export interface Waiting {
  Package: string;
  OldVersion?: string;
  Version: string;
  Origin: string;
}
export interface Notes {
  text?: string;
  security: Set<string>;
}

const MOST_TEXT = 20_000;
const MOST_EACH = 3000;
const MOST_PACKAGES = 10;
const MOST_TIME = 10_000;
const important = [
  /^pve-manager$/,
  /^(qemu-server|pve-qemu-kvm)$/,
  /^(pve-container|lxc-pve)$/,
  /^(pve-storage|libpve-storage-perl|zfsutils-linux)$/,
  /^(corosync|pve-ha-manager|pve-cluster|pve-firewall)$/,
  /^(openssl|openssh-server|sudo|curl)$/,
  /^proxmox-kernel-\d/,
];
const known = new Map<string, Notes>();
const read = new Map<string, Changes>();

export const isSecurity = ({ distributions, changes }: Entry) =>
  /-security\b/.test(distributions) || /\bCVE-\d{4}-\d+/.test(changes);

export function parseChangelog(text: string, since: string | undefined): Entry[] {
  const entries: Entry[] = [];
  for (const block of text.split(/^(?=\S+ \([^)]+\) )/m)) {
    const [, version, distributions] = /^\S+ \(([^)]+)\) ([^;]+);/.exec(block) ?? [];
    if (!version || !distributions) continue;
    if (since && compareVersions(version, since) <= 0) break;
    const changes = block
      .split('\n')
      .slice(1)
      .filter((line) => !/^ -- /.test(line));
    entries.push({ version, distributions, changes: changes.join('\n').trim() });
    if (!since) break;
  }
  return entries;
}

const weightOf = (name: string) => {
  const index = important.findIndex((pattern) => pattern.test(name));
  return index < 0 ? important.length : index;
};
const weightOfAll = ({ packages }: Changes) => Math.min(...packages.map((one) => weightOf(one.package)));

async function readEach(
  lab: ProxmoxLab,
  node: string,
  waiting: Waiting[],
): Promise<{ all: Changes[]; complete: boolean }> {
  const deadline = Date.now() + MOST_TIME;
  const first = waiting
    .filter(({ Package }) => weightOf(Package) < important.length)
    .sort((a, b) => weightOf(a.Package) - weightOf(b.Package))
    .slice(0, MOST_PACKAGES);
  const all: Changes[] = [];
  for (const one of first) {
    const key = `${one.Package} ${one.OldVersion} ${one.Version}`;
    const before = read.get(key);
    if (before) {
      all.push(before);
      continue;
    }
    if (Date.now() > deadline) return { all, complete: false };
    const query = { name: one.Package, version: one.Version };
    const text = await readIfAllowed<string>(lab, `/nodes/${node}/apt/changelog`, query, '10s');
    if (!text) continue;
    const changes = {
      packages: [{ package: one.Package, 'old-version': one.OldVersion, 'new-version': one.Version }],
      entries: parseChangelog(text, one.OldVersion),
    };
    if (changes.entries.length === 0) continue;
    read.set(key, changes);
    all.push(changes);
  }
  return { all, complete: true };
}

const textOf = ({ entries }: Changes) => {
  const text = entries.map(({ changes }) => changes).join('\n');
  return text.length > MOST_EACH ? `${text.slice(0, MOST_EACH)}…` : text;
};
const titleOf = ({ packages }: Changes) =>
  `${packages.map((one) => one.package).join(', ')} ${packages[0]?.['new-version'] ?? ''}`.trim();

export async function notesFor(lab: ProxmoxLab, node: string, waiting: Waiting[]): Promise<Notes> {
  const key = `${node} ${waiting.map(({ Package, Version }) => `${Package}=${Version}`).join(' ')}`;
  const before = known.get(key);
  if (before) return before;
  const grouped = await readIfAllowed<Changes[]>(lab, `/nodes/${node}/apt/update-changelogs`, {}, '15s');
  const each = grouped ? { all: grouped, complete: true } : await readEach(lab, node, waiting);
  const all = each.all.filter(({ entries }) => entries?.length > 0);
  const security = new Set(
    all.filter(({ entries }) => entries.some(isSecurity)).flatMap(({ packages }) => packages.map((one) => one.package)),
  );
  const text = all
    .sort((a, b) => weightOfAll(a) - weightOfAll(b))
    .map((one) => `${titleOf(one)}\n${textOf(one)}`)
    .join('\n\n')
    .slice(0, MOST_TEXT);
  const notes = { security, ...(text ? { text } : {}) };
  for (const old of known.keys()) if (old.startsWith(`${node} `)) known.delete(old);
  if (each.complete) known.set(key, notes);
  return notes;
}
