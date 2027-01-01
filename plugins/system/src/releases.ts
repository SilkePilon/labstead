import type { Lab } from '@labstead/sdk';
import type { System } from './answer.ts';

export interface Release {
  installed: string;
  available: string;
  notes: string;
  link: string;
}
interface Source {
  link: string;
  steps: string;
  newest(lab: Pick<Lab, 'get' | 'fetch'>, system: System): Promise<string | undefined>;
}

const major = (version: string) => Number(version.split('.')[0]);
const parts = (version: string) => version.split(/[.-]/).map(Number);
export function isNewer(a: string, b: string): boolean {
  const [one, two] = [parts(a), parts(b)];
  for (let at = 0; at < Math.max(one.length, two.length); at++) {
    const difference = (one[at] ?? 0) - (two[at] ?? 0);
    if (difference !== 0) return difference > 0;
  }
  return false;
}
const branch = (version: string) => version.split('.').slice(0, 2).join('.');
const textOf = async (lab: Pick<Lab, 'fetch'>, address: string) => (await lab.fetch(address)).text();

const sources: Record<string, Source> = {
  debian: {
    link: 'https://www.debian.org/releases/stable/release-notes/',
    steps:
      'Install all updates, change the release name in the files in /etc/apt, then run apt update, apt upgrade --without-new-pkgs and apt full-upgrade.',
    newest: async (lab, { version }) => {
      const text = await textOf(lab, 'https://deb.debian.org/debian/dists/stable/Release');
      const newest = /^Version: (\S+)/m.exec(text)?.[1];
      return newest && major(newest) > major(version) ? String(major(newest)) : undefined;
    },
  },
  ubuntu: {
    link: 'https://ubuntu.com/server/docs/how-to/software/upgrade-your-release/',
    steps: 'Install all updates, reboot, then run do-release-upgrade.',
    newest: async (lab, { version }) => {
      const text = await textOf(lab, 'https://changelogs.ubuntu.com/meta-release-lts');
      const blocks = text.split(/\n\s*\n/).filter((block) => /^Supported: 1$/m.test(block));
      const ready = blocks.flatMap((block) => /^Version: (\d+\.\d+)\.\d+ LTS$/m.exec(block)?.[1] ?? []);
      return ready.filter((one) => isNewer(one, version)).sort((a, b) => (isNewer(a, b) ? 1 : -1))[0];
    },
  },
  fedora: {
    link: 'https://docs.fedoraproject.org/en-US/quick-docs/upgrading-fedora-offline/',
    steps:
      'Install all updates, then run dnf system-upgrade download --releasever with the new version and dnf offline reboot.',
    newest: async (lab, { version }) => {
      const all = await lab.get<{ version: string }[]>('https://fedoraproject.org/releases.json');
      const newest = Math.max(...all.flatMap((one) => (/^\d+$/.test(one.version) ? Number(one.version) : [])));
      return newest > Number(version) ? String(newest) : undefined;
    },
  },
  alpine: {
    link: 'https://wiki.alpinelinux.org/wiki/Upgrading_Alpine_Linux_to_a_new_release_branch',
    steps: 'Change the version in /etc/apk/repositories, then run apk update and apk upgrade --available, and reboot.',
    newest: async (lab, { version }) => {
      const { latest_stable: newest } = await lab.get<{ latest_stable: string }>(
        'https://alpinelinux.org/releases.json',
      );
      const plain = newest.replace(/^v/, '');
      return /^\d+\.\d+\.\d+$/.test(version) && isNewer(plain, branch(version)) ? plain : undefined;
    },
  },
  'opensuse-leap': {
    link: 'https://en.opensuse.org/SDB:System_upgrade',
    steps: 'Install all updates, then follow the official steps for the new version.',
    newest: async (lab, { version }) => {
      const { Leap = [] } = await lab.get<{ Leap?: { version: string; state: string }[] }>(
        'https://get.opensuse.org/api/v0/distributions.json',
      );
      return Leap.filter(({ state, version: one }) => state === 'Stable' && isNewer(one, version)).map(
        (one) => one.version,
      )[0];
    },
  },
  openwrt: {
    link: 'https://openwrt.org/docs/guide-user/installation/generic.sysupgrade',
    steps:
      'Install the new firmware with the page Attended Sysupgrade or with owut. Packages are not updated one by one on OpenWrt.',
    newest: async (lab, { version }) => {
      const { stable_version: newest } = await lab.get<{ stable_version: string }>(
        'https://downloads.openwrt.org/.versions.json',
      );
      return /^\d/.test(version) && isNewer(newest, version) ? newest : undefined;
    },
  },
};

export async function findRelease(lab: Pick<Lab, 'get' | 'fetch'>, system: System): Promise<Release | undefined> {
  const source = system.proxmox || system.container ? undefined : sources[system.id];
  if (!source) return undefined;
  const available = await source.newest(lab, system);
  return available ? { installed: system.version, available, notes: source.steps, link: source.link } : undefined;
}

export interface News {
  title: string;
  link: string;
  at: number;
}
const plain = (text: string) =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
export async function archNews(lab: Pick<Lab, 'fetch'>): Promise<News[]> {
  const text = await textOf(lab, 'https://archlinux.org/feeds/news/');
  return [...text.matchAll(/<item>([\s\S]*?)<\/item>/g)].flatMap(([, item]) => {
    const of = (tag: string) => new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(item!)?.[1];
    const at = Date.parse(of('pubDate') ?? '');
    return Number.isFinite(at) ? [{ title: plain(of('title') ?? ''), link: of('link') ?? '', at }] : [];
  });
}
