import type { Draft, unused, volume } from '@labstead/sdk';
import type { Snapshot } from '../live/cluster.ts';
import type { Claim } from '../live/types.ts';
import type { ClaimUsage } from '../live/usage.ts';
import type { Grouped } from './groups.ts';

export type VolumeDraft = Draft<typeof volume>;

const MINUTE = 60_000;
const DAY = 86_400_000;

function usersOf(grouped: Grouped): Map<string, Set<string>> {
  const users = new Map<string, Set<string>>();
  for (const unit of grouped.units) {
    const app = grouped.byUnit.get(unit.key)?.id;
    if (!app) continue;
    for (const claim of new Set([...unit.claims, ...unit.pods.flatMap(({ claims }) => claims)])) {
      const key = `${unit.space}/${claim}`;
      users.set(key, (users.get(key) ?? new Set()).add(app));
    }
  }
  return users;
}

function failureOf(claim: Claim, snapshot: Snapshot): string | undefined {
  const notice = snapshot.notices
    .filter(({ on, reason }) => on.uid === claim.id && /Fail/.test(reason))
    .sort((a, b) => b.last - a.last)[0];
  if (!notice) return undefined;
  if (/storageclass.*not found/i.test(notice.message)) return 'Storage class not found';
  return /no space|insufficient|exceed/i.test(notice.message) ? 'Not enough free space' : 'Storage cannot be created';
}

export function readVolumes(
  snapshot: Snapshot,
  grouped: Grouped,
  usage: ReadonlyMap<string, ClaimUsage>,
  now: number,
): VolumeDraft[] {
  const users = usersOf(grouped);
  const classes = new Map(snapshot.storageClasses.map((one) => [one.name, one]));
  const volumes = new Map(snapshot.volumes.map((one) => [one.name, one]));
  const claims = snapshot.claims.map((claim): VolumeDraft => {
    const id = `${claim.space}/${claim.name}`;
    const source = claim.volume ? volumes.get(claim.volume)?.source : undefined;
    const storage = classes.get(claim.className ?? '');
    const apps = [...(users.get(id) ?? [])];
    const load = usage.get(id);
    const waiting = claim.phase === 'Pending';
    const failed = waiting
      ? (failureOf(claim, snapshot) ??
        (!storage?.waits && now - (claim.created ?? now) > 5 * MINUTE ? 'No storage found for this volume' : undefined))
      : undefined;
    const lost = claim.phase === 'Lost';
    return {
      id,
      name: claim.name,
      app: apps[0],
      state: lost || failed ? 'failed' : 'healthy',
      used: load?.used,
      size: source?.type === 'share' && load ? load.size : (claim.size ?? claim.asked),
      type: source?.type === 'share' ? 'share' : 'volume',
      path: source?.server
        ? `${source.server}:${source.path ?? ''}`
        : source?.type === 'folder'
          ? source.path
          : undefined,
      apps,
      grows: storage?.grows ?? false,
      shared: claim.modes.includes('ReadWriteMany'),
      inUse: apps.length > 0,
      ...(apps.length > 0 ? { cannot: ['remove'] } : {}),
      problem: lost ? 'The storage behind it is gone' : (failed ?? claim.resizing),
    };
  });
  return [...claims, ...folders(grouped)];
}

function folders(grouped: Grouped): VolumeDraft[] {
  const found = new Map<string, VolumeDraft>();
  for (const unit of grouped.units) {
    const group = grouped.byUnit.get(unit.key);
    if (!group || group.system) continue;
    for (const pod of unit.pods)
      for (const { path, server, type } of pod.folders) {
        const where = server ?? pod.node;
        if (!where) continue;
        const id = `${type}/${where}${path}`;
        const known = found.get(id);
        if (known) known.apps = [...new Set([...(known.apps ?? []), group.id])];
        else
          found.set(id, {
            id,
            name: path.split('/').filter(Boolean).pop() ?? path,
            app: group.id,
            ...(server ? {} : { machine: pod.node }),
            state: 'healthy',
            type,
            path: server ? `${server}:${path}` : path,
            apps: [group.id],
            inUse: true,
            cannot: ['remove', 'expand'],
          });
      }
  }
  return [...found.values()];
}

export function readUnused(snapshot: Snapshot, grouped: Grouped, now: number): Draft<typeof unused>[] {
  const users = usersOf(grouped);
  const cronClaims = new Set(snapshot.pods.flatMap(({ space, claims }) => claims.map((claim) => `${space}/${claim}`)));
  const released = snapshot.volumes
    .filter(({ phase, size }) => (phase === 'Released' || phase === 'Failed') && size)
    .map((one) => ({
      id: `volume/${one.name}`,
      name: one.claim ? `${one.claim.name} (deleted)` : one.name,
      type: 'volumes' as const,
      size: one.size!,
      reason: 'The app and its volume were deleted, the storage was kept',
      returns: false,
    }));
  const scaled = new Set(
    snapshot.statefulSets.flatMap(({ space, claims }) => claims.map((claim) => `${space}/${claim}`)),
  );
  const idle = snapshot.claims
    .filter(({ space, name, phase, created }) => {
      const id = `${space}/${name}`;
      return (
        phase === 'Bound' && !users.has(id) && !cronClaims.has(id) && !scaled.has(id) && now - (created ?? now) > DAY
      );
    })
    .filter(({ space }) => !snapshot.cronJobs.some((job) => job.space === space))
    .map((one) => ({
      id: `claim/${one.space}/${one.name}`,
      name: one.name,
      type: 'volumes' as const,
      size: one.size ?? one.asked ?? 0,
      reason: 'Not used by any app',
      returns: false,
    }));
  const done = snapshot.pods.filter(
    (pod) => (pod.phase === 'Failed' || pod.phase === 'Succeeded') && pod.owner?.kind !== 'Job',
  );
  const leftovers =
    done.length >= 10
      ? [
          {
            id: 'pods',
            name: 'Finished pods',
            type: 'other' as const,
            size: 0,
            items: done.length,
            reason: 'Evicted or finished, kept by the cluster',
            returns: false,
          },
        ]
      : [];
  return [...released, ...idle, ...leftovers];
}
