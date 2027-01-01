import { type Draft, HostError, type update } from '@labstead/sdk';
import type { AnyLab } from '../api/client.ts';
import { theView } from '../collect.ts';
import { type Distro, distroName, logoOf } from '../read/distro.ts';
import { PLATFORM } from '../read/machines.ts';
import type { Target } from '../target.ts';
import { runChecks } from './checks.ts';
import { upgradeRancher } from './k3s.ts';
import { upgradeK0s, upgradeKubeadm, upgradeMicrok8s } from './kubeadm.ts';
import { orderNodes } from './nodes.ts';
import { isFollowed, newerVersions, readVersion, releaseDate, sources, type Version } from './versions.ts';

type UpdateDraft = Draft<typeof update>;

const byHand: Partial<Record<Distro, (version: Version) => string>> = {
  talos: ({ text }) => `Talos Linux is updated with talosctl upgrade-k8s --to ${text.replace(/^v/, '')}`,
};

const lowest = (versions: string[]): string | undefined =>
  versions.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))[0];

export async function readUpdates(lab: AnyLab): Promise<UpdateDraft[]> {
  const view = theView();
  await view.cluster.ready(lab);
  const { distro } = view;
  const nodes = view.cluster.reflectors.nodes.all;
  if (!isFollowed(distro) || nodes.length === 0) return [];
  const behind = lowest([view.cluster.version, ...nodes.map(({ version }) => version)]) ?? view.cluster.version;
  const versions = await newerVersions(lab, distro, behind);
  const checkedAt = Date.now();
  const grouped = view.group();
  const now = readVersion(behind)!;
  return Promise.all(
    versions.map(async (version): Promise<UpdateDraft> => {
      const minor = version.minor !== now.minor;
      const checks = await runChecks(lab, grouped, version);
      const stopped = checks.find(({ result }) => result === 'stop');
      const hand = byHand[distro]?.(version);
      const source = sources[distro];
      const { todo } = orderNodes(version);
      return {
        id: `cluster/${version.major}.${version.minor}`,
        name: distroName(distro),
        logo: logoOf[distro],
        platform: PLATFORM,
        machines: todo.map(({ name }) => name),
        state: stopped ? 'blocked' : 'scheduled',
        type: 'platform',
        size: minor ? 'minor' : 'patch',
        installed: behind,
        available: version.text,
        source: source?.name,
        tracking: 'channel',
        releasedAt: await releaseDate(lab, distro, version),
        checkedAt,
        needs: ['oneway', ...(nodes.length > 1 && minor ? (['restart'] as const) : [])],
        checks,
        notesLink: source?.notes(version),
        undo: false,
        problem: hand ?? (stopped ? `${stopped.name}: ${stopped.value}` : undefined),
        ...(hand ? { cannot: ['updates'] } : {}),
      };
    }),
  );
}

const upgraders: Partial<Record<Distro, (lab: AnyLab, version: Version, minor: boolean) => Promise<void>>> = {
  k3s: (lab, version, minor) => upgradeRancher(lab, 'k3s', version, minor),
  rke2: (lab, version, minor) => upgradeRancher(lab, 'rke2', version, minor),
  kubeadm: (lab, version) => upgradeKubeadm(lab, version),
  kind: (lab, version) => upgradeKubeadm(lab, version),
  microk8s: (lab, version) => upgradeMicrok8s(lab, version),
  k0s: (lab, version) => upgradeK0s(lab, version),
};

export async function installUpdate(
  lab: AnyLab,
  { update: item }: { update: Target & { available?: string } },
): Promise<void> {
  const view = theView();
  await view.cluster.ready(lab);
  const { distro } = view;
  const upgrade = upgraders[distro];
  const now = readVersion(view.cluster.version);
  const version = readVersion(item.available ?? '');
  if (!upgrade || !version || !now)
    throw new HostError(
      'input',
      byHand[distro]?.(version ?? now!) ?? `${distroName(distro)} cannot be updated from here`,
    );
  const oldest = lowest(view.cluster.reflectors.nodes.all.map((node) => node.version)) ?? view.cluster.version;
  const from = readVersion(oldest)!;
  if (version.minor > from.minor + 1 || version.major !== from.major)
    throw new HostError(
      'input',
      `Kubernetes updates go one minor version at a time. ${from.major}.${from.minor + 1} comes first`,
    );
  const checks = await runChecks(lab, view.group(), version);
  const stop = checks.find(({ result }) => result === 'stop');
  if (stop) throw new HostError('input', `${stop.name}: ${stop.value}`);
  await upgrade(lab, version, version.minor !== from.minor);
  view.cluster.version = version.text;
}

export const updates = { on: ['update'], install: installUpdate };
