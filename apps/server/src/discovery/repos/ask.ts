import type { Finds } from '@labstead/sdk';
import { portsOf } from '../apps/places.ts';
import { type ask, fitsProbe, type knock } from '../apps/probe.ts';
import type { Rules } from '../apps/rules.ts';
import { firstOf, inTurn } from '../work.ts';
import { type RepoHost, webHosts } from './hosts.ts';

export interface Answered {
  rules: Rules;
  find: Finds;
  address: string;
  text: string;
}
interface Candidate {
  rules: Rules;
  find: Finds;
}
interface Origin {
  address: string;
  host: string;
  port: number;
  candidates: Candidate[];
}
export interface Tools {
  ask: typeof ask;
  knock: typeof knock;
}

const KNOCK_MS = 1500;
const AT_ONCE = 3;

const candidatesOf = (all: readonly Rules[]): Candidate[] =>
  all
    .filter(({ plugin }) => plugin.git)
    .flatMap((rules) => rules.finds.filter(({ probe }) => probe).map((find) => ({ rules, find })));

const originsOf = (place: RepoHost, candidates: Candidate[]): Origin[] => {
  const origins: Origin[] = [];
  const add = (scheme: 'https' | 'http', host: string, port: number | undefined, wanted: Candidate[]) => {
    const number = port ?? (scheme === 'https' ? 443 : 80);
    if (wanted.length && !origins.some((one) => one.host === host && one.port === number))
      origins.push({
        address: `${scheme}://${host}${port ? `:${port}` : ''}`,
        ...{ host, port: number, candidates: wanted },
      });
  };
  if (place.scheme === 'https' || place.scheme === 'http') {
    add(place.scheme, place.host, place.port ? Number(place.port) : undefined, candidates);
    return origins;
  }
  for (const host of webHosts(place.host)) {
    add('https', host, undefined, candidates);
    add('http', host, undefined, candidates);
    for (const port of new Set(candidates.flatMap(({ find }) => portsOf(find))))
      add(
        'http',
        host,
        port,
        candidates.filter(({ find }) => portsOf(find).includes(port)),
      );
  }
  return origins;
};

export const askHost = async (
  place: RepoHost,
  all: readonly Rules[],
  { ask, knock }: Tools,
): Promise<Answered | null> => {
  const origins = originsOf(place, candidatesOf(all));
  const open = await inTurn(
    origins,
    origins.length,
    async ({ host, port }) => (await knock(host.replace(/^\[|\]$/g, ''), port, KNOCK_MS)) === 'open',
  );
  for (const [index, { address, candidates }] of origins.entries()) {
    if (!open[index]) continue;
    for (const folder of ['', ...place.folders.map((name) => `/${name}`)]) {
      const groups = Array.from({ length: Math.ceil(candidates.length / AT_ONCE) }, (_, at) =>
        candidates.slice(at * AT_ONCE, (at + 1) * AT_ONCE),
      );
      for (const group of groups) {
        const found = await firstOf(group, async ({ rules, find }, signal): Promise<Answered | null> => {
          const heard = await ask(`${address}${folder}${find.probe!.path}`, { signal });
          if (!heard || !fitsProbe(find.probe!, heard)) return null;
          return { rules, find, address: `${address}${folder}${find.path ?? ''}`, text: heard.text };
        });
        if (found) return found;
      }
    }
  }
  return null;
};
