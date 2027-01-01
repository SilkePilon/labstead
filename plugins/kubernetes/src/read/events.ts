import type { Draft, event } from '@labstead/sdk';
import type { Snapshot } from '../live/cluster.ts';
import type { Notice, Pod } from '../live/types.ts';
import type { Group, Grouped } from './groups.ts';
import { endProblem, evicted, imageProblem, scheduleProblem, titleOf } from './words.ts';

export type EventDraft = Draft<typeof event>;

const KEPT = 86_400_000;
const MOST = 300;
const PAUSE = 30 * 60_000;

const podReasons: Record<string, (notice: Notice) => Pick<EventDraft, 'type' | 'reason' | 'level'> | undefined> = {
  FailedScheduling: ({ message }) => ({ type: 'other', reason: scheduleProblem(message), level: 'look' }),
  Evicted: ({ message }) => ({ type: 'stop', reason: evicted(message), level: 'look' }),
  Failed: ({ message }) =>
    /^Failed to pull image/.test(message) ? { type: 'other', reason: imageProblem(message), level: 'look' } : undefined,
  FailedMount: () => ({ type: 'other', reason: 'Volume cannot be mounted', level: 'look' }),
  FailedAttachVolume: () => ({ type: 'other', reason: 'Volume cannot be attached', level: 'look' }),
  FailedCreate: ({ message }) => ({
    type: 'other',
    reason: /quota/.test(message) ? 'Limit of the namespace reached' : 'Not allowed by a policy of the cluster',
    level: 'look',
  }),
};

const appName = (group: Group) => group.name ?? titleOf(group.base);

export class EventLog {
  #known = new Map<string, EventDraft>();
  #episodes = new Map<string, EventDraft>();
  #boots = new Map<string, string>();
  #ready = new Map<string, { ready: boolean; at: number }>();

  read(snapshot: Snapshot, grouped: Grouped, names: ReadonlyMap<string, string>, now: number): EventDraft[] {
    const groupOf = new Map<string, Group>();
    const pods = new Map<string, Pod>();
    for (const unit of grouped.units) {
      const group = grouped.byUnit.get(unit.key);
      for (const pod of unit.pods) {
        pods.set(pod.id, pod);
        if (group) groupOf.set(pod.id, group);
      }
    }
    for (const unit of grouped.units) {
      const group = grouped.byUnit.get(unit.key);
      if (group) for (const pod of unit.pods) this.#readPod(pod, group, names.get(group.id) ?? appName(group));
    }
    this.#readNotices(snapshot, grouped, groupOf, pods, names);
    this.#readNodes(snapshot, now);
    return this.#trim(now);
  }

  #put(draft: EventDraft): void {
    this.#known.set(draft.id, draft);
  }

  #putEpisode(what: Omit<EventDraft, 'id' | 'at'>, first: number, last: number): void {
    const base = `${what.app}/${what.reason}`;
    const open = this.#episodes.get(base);
    if (open && first <= (open.endedAt ?? open.at) + PAUSE && last >= open.at - PAUSE) {
      const end = Math.max(open.endedAt ?? open.at, last);
      open.at = Math.min(open.at, first);
      if (end - open.at > 60_000) open.endedAt = end;
      return;
    }
    const draft: EventDraft = {
      ...what,
      id: `${base}/${first}`,
      at: first,
      ...(last - first > 60_000 ? { endedAt: last } : {}),
    };
    this.#episodes.set(base, draft);
    this.#put(draft);
  }

  #readPod(pod: Pod, group: Group, name: string): void {
    for (const { name: container, last, restarts } of pod.containers) {
      if (!last?.at) continue;
      const reason = endProblem(last.reason, last.exit);
      const crash = last.reason === 'OOMKilled' || (last.exit !== 0 && last.exit !== 143);
      this.#put({
        id: `${pod.id}/${container}/${restarts}`,
        name,
        app: group.id,
        machine: pod.node,
        at: last.at,
        type: crash ? 'crash' : 'restart',
        reason,
        level: crash ? 'look' : 'info',
      });
    }
  }

  #readNotices(
    snapshot: Snapshot,
    grouped: Grouped,
    groupOf: Map<string, Group>,
    pods: Map<string, Pod>,
    names: ReadonlyMap<string, string>,
  ): void {
    const owners = new Map(grouped.units.map((unit) => [`${unit.space}/${unit.name}`, grouped.byUnit.get(unit.key)]));
    for (const notice of [...snapshot.notices].sort((a, b) => a.last - b.last)) {
      const { on, reason, first, last } = notice;
      if (on.kind === 'Node' && reason === 'Rebooted') {
        this.#put({
          id: `reboot/${on.name}/${Math.round(last / 60_000)}`,
          name: on.name,
          machine: on.name,
          at: last,
          type: 'reboot',
          level: 'info',
        });
        continue;
      }
      if (on.kind === 'Node' && (reason === 'SystemOOM' || reason === 'OOMKilling')) {
        this.#put({
          id: `memory/${on.name}/${Math.round(last / 60_000)}`,
          name: on.name,
          machine: on.name,
          at: last,
          type: 'crash',
          reason: 'Out of memory',
          level: 'look',
        });
        continue;
      }
      const found = podReasons[reason]?.(notice);
      if (!found) continue;
      const group =
        groupOf.get(on.uid) ??
        owners.get(`${on.space}/${on.name.replace(/-[a-z0-9]{6,10}(-[a-z0-9]{5})?$/, '')}`) ??
        owners.get(`${on.space}/${on.name}`);
      if (!group) continue;
      this.#putEpisode(
        { ...found, name: names.get(group.id) ?? appName(group), app: group.id, machine: pods.get(on.uid)?.node },
        first ?? last,
        last,
      );
    }
  }

  #readNodes(snapshot: Snapshot, now: number): void {
    for (const { name, bootId, ready, since } of snapshot.nodes) {
      const before = this.#boots.get(name);
      if (before && bootId && before !== bootId)
        this.#put({
          id: `reboot/${name}/${bootId}`,
          name,
          machine: name,
          at: since ?? now,
          type: 'reboot',
          level: 'info',
        });
      if (bootId) this.#boots.set(name, bootId);
      const was = this.#ready.get(name);
      const is = ready === 'yes';
      if (!was || was.ready !== is) {
        const at = since ?? now;
        if (!is)
          this.#put({
            id: `outage/${name}/${at}`,
            name,
            machine: name,
            at,
            type: 'outage',
            reason: 'Machine offline',
            level: 'bad',
          });
        else if (was) {
          const open = this.#known.get(`outage/${name}/${was.at}`);
          if (open) open.endedAt = at;
        }
        this.#ready.set(name, { ready: is, at });
      }
    }
  }

  #trim(now: number): EventDraft[] {
    const list = [...this.#known.values()]
      .filter(({ at, endedAt }) => now - (endedAt ?? at) < KEPT)
      .sort((a, b) => b.at - a.at)
      .slice(0, MOST);
    this.#known = new Map(list.map((one) => [one.id, one]));
    for (const [base, { id }] of this.#episodes) if (!this.#known.has(id)) this.#episodes.delete(base);
    return list;
  }
}
