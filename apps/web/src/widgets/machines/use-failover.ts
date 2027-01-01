import { failover, tolerated } from '@labstead/sdk';
import { useMemo } from 'react';
import { useItems } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { byAge, type Machine, share } from '../../live/lab';
import { type App, useById, useSteady } from './lib';

type Part = ItemOf<'part'>;
type Platform = ItemOf<'platform'>;
const placeOf = ({ id, state, host, platform, takesApps, role, memoryUsed, memorySize }: Machine) =>
  [id, state, host, platform, takesApps, role, Math.round((share(memoryUsed, memorySize) ?? 0) / 2)].join();
const partOf = ({ id, state, machine, app, image }: Part) => [id, state, machine, app, image].join();

export interface Fall {
  restarts: App[];
  stays: App[];
  lost: App[];
  memory: Record<string, number>;
  highest: number;
}
export function useHome() {
  const { items: machines, state: first } = useItems('machine');
  const { items: parts, state: second } = useItems('part');
  const { items: platforms, state: third } = useItems('platform');
  const state = [second, third].includes('loading') ? 'loading' : first;
  const signature = `${machines.map(placeOf).join(';')}|${parts.map(partOf).join(';')}|${platforms.map(({ id, shared }) => `${id}${shared}`).join()}`;
  const home = useMemo(() => ({ machines, parts, platforms }), [machines, parts, platforms]);
  return { home: useSteady(home, signature), signature, state };
}
function fallOf(
  gone: string,
  home: { machines: readonly Machine[]; parts: readonly Part[]; platforms: readonly Platform[] },
  apps: Map<string, App>,
): Fall {
  const { moves, lost, kept, memory } = failover(gone, home);
  const byId = new Map(home.parts.map((part) => [part.id, part.app]));
  const appsOf = (ids: string[]) => new Set(ids.flatMap((id) => byId.get(id) ?? []));
  const dark = appsOf(lost);
  const moving = appsOf(moves.map(({ part }) => part));
  const named = (ids: Iterable<string>) =>
    [...ids].flatMap((id) => apps.get(id) ?? []).sort((a, b) => a.name.localeCompare(b.name));
  return {
    lost: named(dark),
    restarts: named([...moving].filter((id) => !dark.has(id))),
    stays: named([...appsOf(kept)].filter((id) => !dark.has(id) && !moving.has(id))),
    memory,
    highest: Math.max(0, ...Object.values(memory)),
  };
}

export function useFailover() {
  const { home, signature, state } = useHome();
  const apps = useSteady(useById('app'), String(useItems('app').items.length));
  return useMemo(() => {
    const shared = new Set(home.platforms.filter((one) => one.shared).map(({ id }) => id));
    const machines = home.machines.filter((one) => one.platform !== undefined && shared.has(one.platform)).sort(byAge);
    const falls = new Map<string, Fall>();
    return {
      state,
      machines,
      home,
      possible: machines.length > 1,
      tolerates: tolerated(home),
      fall(id: string) {
        const fall = falls.get(id) ?? fallOf(id, home, apps);
        falls.set(id, fall);
        return fall;
      },
    };
  }, [signature, apps, state]);
}
export type Failing = ReturnType<typeof useFailover>;

const many = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
export function verdictOf({ machines, tolerates, fall }: Failing, pick: string | null): [title: string, note: string] {
  if (!pick) {
    const highest = machines.length > 20 ? 0 : Math.max(0, ...machines.map(({ id }) => fall(id).highest));
    return [
      tolerates ? `Tolerates ${many(tolerates, 'failure')}` : 'Tolerates no failure',
      tolerates
        ? highest
          ? `At most ${Math.round(highest)}% memory afterwards`
          : 'Apps restart on other machines'
        : 'Some apps would stay offline',
    ];
  }
  const { lost, restarts, stays } = fall(pick);
  const parts = [
    lost.length && `${many(lost.length, 'app')} offline`,
    restarts.length && `${many(restarts.length, 'app')} ${restarts.length === 1 ? 'restarts' : 'restart'}`,
    stays.length && `${stays.length} unaffected`,
  ].filter(Boolean);
  return [
    `Without ${machines.find(({ id }) => id === pick)?.name ?? pick}`,
    parts.length ? parts.join(', ') : 'No apps affected',
  ];
}

export function useImpact(id: string | undefined): { apps: App[]; guests: Machine[] } {
  const { home, signature } = useHome();
  const apps = useById('app');
  return useMemo(() => {
    if (!id) return { apps: [], guests: [] };
    const { lost } = failover(id, { ...home, platforms: [] });
    const byId = new Map(home.parts.map((part) => [part.id, part.app]));
    const inside = new Set([id]);
    for (let size = 0; size !== inside.size; ) {
      size = inside.size;
      for (const { id: own, host } of home.machines) if (host !== undefined && inside.has(host)) inside.add(own);
    }
    const ids = new Set(lost.flatMap((part) => byId.get(part) ?? []));
    if (!home.parts.length)
      for (const app of apps.values())
        if (app.state === 'running' && app.machines?.length && app.machines.every((one) => inside.has(one)))
          ids.add(app.id);
    return {
      apps: [...ids].flatMap((one) => apps.get(one) ?? []),
      guests: home.machines.filter((one) => one.id !== id && inside.has(one.id) && one.state === 'online'),
    };
  }, [id, signature, apps]);
}
