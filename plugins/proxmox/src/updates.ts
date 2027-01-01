import type { Draft, update } from '@labstead/sdk';
import { readIfAllowed, write } from './api.ts';
import { ready } from './basics.ts';
import { notesFor, type Waiting } from './changelog.ts';
import { inGroups } from './groups.ts';
import { learnFacts, memory, onlineNodes } from './memory.ts';
import type { ProxmoxLab } from './options.ts';
import { nodeId } from './places.ts';
import { hasRight, rightsOf } from './rights.ts';
import { sshRun, sshWorks } from './ssh.ts';
import { follow } from './tasks.ts';
import { compareVersions, newestKernel } from './versions.ts';

type Update = Draft<typeof update>;
interface Installed extends Waiting {
  CurrentState?: string;
  RunningKernel?: string;
  ManagerVersion?: string;
}
interface Repositories {
  errors: { path: string; error: string }[];
  'standard-repos': { handle: string; status?: number | boolean }[];
}

const REFRESH_AFTER = 12 * 3_600_000;
const REFRESH_WAIT = '8s';
const NEWEST_RELEASE = 9;
const ROADMAP = 'https://pve.proxmox.com/wiki/Roadmap';
const guideTo = (from: number) => `https://pve.proxmox.com/wiki/Upgrade_from_${from}_to_${from + 1}`;

async function refreshList(lab: ProxmoxLab, node: string): Promise<void> {
  const key = `refreshed/${node}`;
  const last = (await lab.keep.get<number>(key)) ?? 0;
  if (Date.now() - last < REFRESH_AFTER) return;
  await lab.keep.set(key, Date.now());
  const refreshed = write(lab, 'POST', `/nodes/${node}/apt/update`, { quiet: true })
    .then((upid) => follow(lab, upid, false))
    .catch((error) => lab.log(`The package list of ${node} was not refreshed`, error.message));
  await Promise.race([refreshed, lab.sleep(REFRESH_WAIT)]);
}

async function checkSources(lab: ProxmoxLab, node: string): Promise<void> {
  const [sources, subscription] = await Promise.all([
    readIfAllowed<Repositories>(lab, `/nodes/${node}/apt/repositories`),
    readIfAllowed<{ status: string }>(lab, `/nodes/${node}/subscription`),
  ]);
  memory.updateSources.delete(node);
  if (!sources) return;
  const on = (handle: string) => Boolean(sources['standard-repos'].find((one) => one.handle === handle)?.status);
  if (on('no-subscription') || on('test')) return;
  if (!on('enterprise')) memory.updateSources.set(node, 'No package source of Proxmox VE is switched on');
  else if (subscription && subscription.status !== 'active')
    memory.updateSources.set(node, 'The enterprise package source needs a subscription, so no updates arrive');
}

async function securityBySsh(lab: ProxmoxLab, node: string): Promise<Set<string>> {
  const { code, out } = await sshRun(lab, node, 'LC_ALL=C apt-get -s dist-upgrade', { timeout: '60s' });
  if (code !== 0) return new Set();
  const lines = out.split('\n').filter((line) => /^Inst \S+ .*\(\S+ [^)]*security/i.test(line));
  return new Set(lines.map((line) => line.split(' ')[1]!));
}

function packagesUpdate(
  node: string,
  waiting: Waiting[],
  facts: { version: string; security: Set<string>; notes?: string; ssh: boolean },
): Update {
  const manager = waiting.find(({ Package }) => Package === 'pve-manager');
  const kernel = waiting.some(({ Package }) => /^(proxmox|pve)-kernel-\d/.test(Package));
  const count = `${waiting.length} ${waiting.length === 1 ? 'package' : 'packages'}`;
  return {
    id: `packages/${node}`,
    name: `Proxmox VE on ${node}`,
    logo: 'proxmox',
    machine: nodeId(node),
    machines: [nodeId(node)],
    platform: 'platform',
    state: 'scheduled',
    type: 'packages',
    size: 'packages',
    installed: facts.version,
    available: manager?.Version ?? count,
    source: 'Proxmox VE and Debian packages',
    checkedAt: Date.now(),
    needs: [
      ...(facts.security.size > 0 ? (['security'] as const) : []),
      ...(kernel ? (['reboot'] as const) : []),
      'oneway',
    ],
    packages: waiting
      .map(({ Package, OldVersion, Version }) => ({
        name: Package,
        installed: OldVersion,
        available: Version,
        ...(facts.security.has(Package) ? { security: true } : {}),
      }))
      .sort((a, b) => Number(b.security ?? false) - Number(a.security ?? false) || a.name.localeCompare(b.name)),
    fixes: facts.security.size,
    notes: facts.notes,
    notesLink: ROADMAP,
    undo: false,
    ...(facts.ssh ? {} : { cannot: ['updates'], problem: 'Add SSH access to this connection to install from here' }),
  };
}

export function readCheck(out: string): NonNullable<Update['checks']> {
  const plain = out.replaceAll(new RegExp(`${String.fromCharCode(27)}\\[[\\d;]*m`, 'g'), '');
  return [...plain.matchAll(/^(WARN|FAIL): (.+)$/gm)].map(([, level, text]) => ({
    name: level === 'FAIL' ? 'Must be solved first' : 'Warning',
    value: text!.trim(),
    result: level === 'FAIL' ? ('stop' as const) : ('look' as const),
  }));
}

async function releaseUpdate(lab: ProxmoxLab, node: string, version: string, ssh: boolean): Promise<Update[]> {
  const release = Number(version.split('.')[0]);
  if (!(release < NEWEST_RELEASE)) return [];
  const tool = `pve${release}to${release + 1}`;
  const answer = ssh
    ? await sshRun(lab, node, `command -v ${tool} >/dev/null && ${tool} --full`, { timeout: '120s' }).catch(
        () => undefined,
      )
    : undefined;
  const checks = readCheck(answer?.out ?? '');
  return [
    {
      id: `release/${node}`,
      name: `Proxmox VE ${release + 1} on ${node}`,
      logo: 'proxmox',
      machine: nodeId(node),
      machines: [nodeId(node)],
      platform: 'platform',
      state: 'review',
      type: 'platform',
      size: 'major',
      installed: version,
      available: String(release + 1),
      checkedAt: Date.now(),
      needs: ['breaking', 'oneway', 'reboot'],
      ...(checks.length > 0 ? { checks } : {}),
      notes: `A new major release is installed by hand. The official guide has the steps. ${tool} on the node checks first if it is ready.`,
      notesLink: guideTo(release),
      undo: false,
      cannot: ['updates'],
    },
  ];
}

async function updatesOf(lab: ProxmoxLab, node: string, ssh: boolean): Promise<Update[]> {
  const mayChange = hasRight(await rightsOf(lab), `/nodes/${node}`, 'Sys.Modify');
  await checkSources(lab, node);
  if (mayChange && !memory.updateSources.has(node)) await refreshList(lab, node);
  const [waiting = [], installed = []] = await Promise.all([
    readIfAllowed<Waiting[]>(lab, `/nodes/${node}/apt/update`, {}, '60s'),
    readIfAllowed<Installed[]>(lab, `/nodes/${node}/apt/versions`, {}, '60s'),
  ]);
  const running = installed.find(({ RunningKernel }) => RunningKernel)?.RunningKernel;
  const newest = newestKernel(installed);
  const old = running !== undefined && newest !== undefined && compareVersions(newest, running) > 0;
  learnFacts(nodeId(node), { rebootNeeded: old, rebootReason: old ? `Kernel ${newest}` : undefined });
  const manager = installed.find(({ Package }) => Package === 'pve-manager');
  const version =
    /\d+(?:\.\d+)+/.exec(manager?.ManagerVersion ?? '')?.[0] ?? manager?.OldVersion ?? memory.version ?? '';
  const release = await releaseUpdate(lab, node, version, ssh);
  if (waiting.length === 0) return release;
  const notes = mayChange ? await notesFor(lab, node, waiting) : undefined;
  const exact = ssh ? await securityBySsh(lab, node).catch(() => new Set<string>()) : new Set<string>();
  const security = new Set([...exact, ...(notes?.security ?? [])]);
  return [packagesUpdate(node, waiting, { version, security, notes: notes?.text, ssh }), ...release];
}

export async function collectUpdates(lab: ProxmoxLab) {
  await ready(lab);
  const ssh = await sshWorks(lab);
  const lists = await inGroups(onlineNodes(), 2, (node) => updatesOf(lab, node, ssh));
  return { update: lists.flat() };
}
