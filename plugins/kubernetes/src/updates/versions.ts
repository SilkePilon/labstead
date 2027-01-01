import type { AnyLab } from '../api/client.ts';
import type { Distro } from '../read/distro.ts';

export interface Version {
  major: number;
  minor: number;
  patch: number;
  build: string;
  text: string;
}
export function readVersion(text: string): Version | undefined {
  const [, major, minor, patch, build = ''] = /^v?(\d+)\.(\d+)\.(\d+)(.*)$/.exec(text.trim()) ?? [];
  return major === undefined
    ? undefined
    : { major: Number(major), minor: Number(minor), patch: Number(patch), build, text: text.trim() };
}
const buildNumber = ({ build }: Version) => Number(/(\d+)$/.exec(build)?.[1] ?? 0);
export const compareVersions = (a: Version, b: Version): number =>
  a.major - b.major || a.minor - b.minor || a.patch - b.patch || buildNumber(a) - buildNumber(b);

const hosts = {
  k3s: 'https://update.k3s.io/v1-release/channels',
  rke2: 'https://update.rke2.io/v1-release/channels',
  kubeadm: 'https://dl.k8s.io/release',
  k0s: 'https://docs.k0sproject.io/stable.txt',
  microk8s: 'https://api.snapcraft.io/v2/snaps/info/microk8s?fields=version',
} as const;
type Followed = keyof typeof hosts;
export const isFollowed = (distro: Distro): distro is Followed | 'talos' => distro in hosts || distro === 'talos';

interface Channel {
  name: string;
  latest?: string;
}
async function fromChannels(lab: AnyLab, url: string, now: Version): Promise<string[]> {
  const { data } = await lab.get<{ data: Channel[] }>(url);
  const latest = new Map(data.map(({ name, latest: version }) => [name, version]));
  const stable = readVersion(latest.get('stable') ?? '');
  return [now.minor, now.minor + 1]
    .filter((minor) => stable && minor <= stable.minor)
    .map((minor) => latest.get(`v${now.major}.${minor}`))
    .filter((version) => version !== undefined);
}

async function fromReleases(lab: AnyLab, now: Version): Promise<string[]> {
  const one = (minor: number) =>
    lab
      .get<string>(`${hosts.kubeadm}/stable-${now.major}.${minor}.txt`)
      .then((text) => text.trim())
      .catch(() => undefined);
  const found = await Promise.all([one(now.minor), one(now.minor + 1)]);
  return found.filter((version) => version !== undefined);
}

async function fromSnaps(lab: AnyLab, now: Version): Promise<string[]> {
  const answer = await lab.get(hosts.microk8s, { headers: { 'snap-device-series': '16' } });
  return (answer['channel-map'] as { channel: { track: string; risk: string }; version: string }[])
    .filter(
      ({ channel }) =>
        channel.risk === 'stable' &&
        [now.minor, now.minor + 1].some((minor) => channel.track === `${now.major}.${minor}`),
    )
    .map(({ version }) => version);
}

export async function newerVersions(lab: AnyLab, distro: Distro, current: string): Promise<Version[]> {
  const now = readVersion(current);
  if (!now || !isFollowed(distro)) return [];
  const list =
    distro === 'k3s' || distro === 'rke2'
      ? await fromChannels(lab, hosts[distro], now)
      : distro === 'kubeadm' || distro === 'talos'
        ? await fromReleases(lab, now)
        : distro === 'microk8s'
          ? await fromSnaps(lab, now)
          : [(await lab.get<string>(hosts.k0s)).trim()];
  const best = new Map<number, Version>();
  for (const version of list.map(readVersion)) {
    if (!version || compareVersions(version, now) <= 0) continue;
    const known = best.get(version.minor);
    if (!known || compareVersions(version, known) > 0) best.set(version.minor, version);
  }
  return [...best.values()].sort(compareVersions);
}

export const sources: Partial<Record<Distro, { name: string; repo: string; notes(version: Version): string }>> = {
  k3s: {
    name: 'K3s stable channel',
    repo: 'k3s-io/k3s',
    notes: ({ text }) => `https://github.com/k3s-io/k3s/releases/tag/${encodeURIComponent(text)}`,
  },
  rke2: {
    name: 'RKE2 stable channel',
    repo: 'rancher/rke2',
    notes: ({ text }) => `https://github.com/rancher/rke2/releases/tag/${encodeURIComponent(text)}`,
  },
  k0s: {
    name: 'k0s stable release',
    repo: 'k0sproject/k0s',
    notes: ({ text }) => `https://github.com/k0sproject/k0s/releases/tag/${encodeURIComponent(text)}`,
  },
  kubeadm: {
    name: 'Kubernetes stable release',
    repo: 'kubernetes/kubernetes',
    notes: ({ major, minor }) =>
      `https://github.com/kubernetes/kubernetes/blob/master/CHANGELOG/CHANGELOG-${major}.${minor}.md`,
  },
  talos: {
    name: 'Kubernetes stable release',
    repo: 'kubernetes/kubernetes',
    notes: ({ major, minor }) =>
      `https://github.com/kubernetes/kubernetes/blob/master/CHANGELOG/CHANGELOG-${major}.${minor}.md`,
  },
  microk8s: {
    name: 'MicroK8s stable channel',
    repo: 'canonical/microk8s',
    notes: ({ major, minor }) => `https://github.com/canonical/microk8s/releases/tag/v${major}.${minor}`,
  },
};

export async function releaseDate(lab: AnyLab, distro: Distro, version: Version): Promise<number | undefined> {
  const repo = sources[distro]?.repo;
  if (!repo) return undefined;
  const key = `released/${repo}/${version.text}`;
  const known = await lab.keep.get<number>(key);
  if (known !== undefined) return known || undefined;
  const release = await lab
    .get(`https://api.github.com/repos/${repo}/releases/tags/${encodeURIComponent(version.text)}`)
    .catch(() => undefined);
  const time = Date.parse(release?.published_at ?? '');
  if (Number.isFinite(time)) await lab.keep.set(key, time);
  return Number.isFinite(time) ? time : undefined;
}

const comparator = /(>=|<=|>|<|=|\^|~|!=)?\s*v?(\d+)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?(-[\w.-]+)?/g;
export function allows(range: string, { major, minor, patch }: Version): boolean {
  const order = (a: number, b: number, c: number) => major - a || minor - b || patch - c;
  return range.split('||').some((part) =>
    [...part.matchAll(comparator)].every(([, sign = '=', a = '0', b, c]) => {
      const first = Number(a);
      const second = Number(b ?? 0);
      const third = Number(c ?? 0);
      const loose = b === undefined || Number.isNaN(second) || c === undefined || Number.isNaN(third);
      const difference = order(first, Number.isNaN(second) ? 0 : second, Number.isNaN(third) ? 0 : third);
      if (sign === '>=') return difference >= 0;
      if (sign === '>')
        return loose && b !== undefined ? major > first || (major === first && minor > second) : difference > 0;
      if (sign === '<') return difference < 0;
      if (sign === '<=')
        return loose && b !== undefined ? major < first || (major === first && minor <= second) : difference <= 0;
      if (sign === '!=') return difference !== 0;
      if (sign === '^') return major === first && difference >= 0;
      if (b === undefined || Number.isNaN(second)) return major === first;
      return major === first && minor === second && (loose || (sign === '~' ? patch >= third : patch === third));
    }),
  );
}
