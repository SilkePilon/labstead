import { publicRepo, sameRepo } from '@labstead/sdk';
import type { Core, Log } from '../../core.ts';
import { isAddress, isInner, parsePlace } from '../../items/address.ts';
import { findSpots, type Scene } from '../apps/places.ts';
import { ask, knock } from '../apps/probe.ts';
import type { App, Match, Rules } from '../apps/rules.ts';
import { inTurn } from '../work.ts';
import { type Answered, askHost, type Tools } from './ask.ts';
import { hostsOfRepos, type Known, knownPlace, ownAddress, type RepoHost, restPlace, shownHost } from './hosts.ts';

export interface RepoService extends Known {
  id: string;
  name: string;
  apps: number;
  signature: string;
}
export interface RepoServices {
  services: RepoService[];
  own: Map<string, number>;
}
export interface Placed {
  match: Match;
  address?: string;
}
interface Needs {
  core: Core;
  log: Log;
  tools?: Tools;
  now?: () => number;
}

const AGAIN = 10 * 60_000;
const AT_ONCE = 3;
const bareAddress = (address: string) => address.replace(/^[a-z]+:\/\/(?:[^/@]*@)?/i, '').replace(/\/+$/, '');
const shortName = (host: string) => host.replace(/\.svc\.cluster\.local$/, '.svc');
const spaceOf = (host: string) => /^[^.]+\.([^.]+)\.svc$/.exec(shortName(host))?.[1];

const matchKey = ({ rules, app }: Match) => `${rules.entry.id}@${app.id}`;

const ownerOf = (place: RepoHost, matches: readonly Match[], scene: Scene): Match | undefined => {
  const web = place.scheme === 'https' || place.scheme === 'http';
  const port = Number(place.port ?? (place.scheme === 'https' ? 443 : place.scheme === 'http' ? 80 : 22));
  const host = shortName(place.host);
  const names = (match: Match) => {
    const own = (match.app.addresses ?? []).flatMap((text) => parsePlace(text) ?? []);
    const spots = findSpots(match, { ...scene, around: { ...scene.around, cluster: true } });
    return [...own, ...spots].map((one) => ({ host: shortName(one.host), port: one.port }));
  };
  const publishes = ({ part }: Match) => part?.ports?.some(({ outside }) => outside === port) ?? false;
  const named = matches.find((match) =>
    names(match).some(
      (one) => one.host === host && (!isAddress(host) || one.port === port || (!web && publishes(match))),
    ),
  );
  if (named) return named;
  const space = spaceOf(host) ?? (/^[^.]+\.([^.]+)$/.exec(host)?.[1] as string | undefined);
  const near = space ? matches.filter(({ app }) => (app as App & { space?: string }).space === space) : [];
  return near.length === 1 && (spaceOf(host) || isInner(host)) ? near[0] : undefined;
};

export const createRepoServices = ({ core, log, tools = { ask, knock }, now = Date.now }: Needs) => {
  const answers = new Map<string, { at: number; found: Answered | null }>();

  const answerOf = async (place: RepoHost, all: readonly Rules[]) => {
    const key = `${place.scheme} ${shownHost(place)}`;
    const before = answers.get(key);
    if (before && (before.found || now() - before.at < AGAIN)) return before.found;
    if (core.config.offline && !isInner(place.host)) return null;
    const found = await askHost(place, all, tools);
    answers.set(key, { at: now(), found });
    log.debug(found ? 'A git service was recognized' : 'A git service does not say what it is', {
      host: shownHost(place),
      ...(found ? { plugin: found.rules.entry.id } : {}),
    });
    return found;
  };
  const textAt = async (address: string, { path = '', probe }: Answered['find']) => {
    const plain = address.replace(/\/+$/, '');
    const heard = await tools.ask((path && plain.endsWith(path) ? plain.slice(0, -path.length) : plain) + probe!.path);
    return heard?.text;
  };
  const twinOf = async (answered: Answered, mine: readonly Placed[]) => {
    for (const { match, address } of mine)
      if (address && match.rules.entry.id === answered.rules.entry.id)
        if ((await textAt(address, answered.find)) === answered.text) return matchKey(match);
    return undefined;
  };

  const charts = new Map<string, Promise<boolean>>();
  const holdsCharts = (repo: string) => {
    let known = charts.get(repo);
    if (!known) {
      known = tools
        .ask(`${repo}/index.yaml`)
        .then((heard) => heard?.status === 200 && /^apiVersion:/m.test(heard.text) && /^entries:/m.test(heard.text));
      charts.set(repo, known);
    }
    return known;
  };
  const withoutCharts = async (place: RepoHost): Promise<number> => {
    if (place.scheme !== 'https' && place.scheme !== 'http') return place.apps;
    const held = new Map(
      await inTurn([...new Set(place.repos)], AT_ONCE, async (repo) => [repo, await holdsCharts(repo)] as const),
    );
    return place.repos.filter((repo) => !held.get(repo)).length;
  };

  const reposNow = (): string[] =>
    (core.items.all('app') as App[]).flatMap(({ repo, repoPath, chart, chartSource }) => {
      const address = repo && publicRepo(repo);
      const isChart = (chart && !repoPath) || (address && chartSource && sameRepo(chartSource, address));
      return address && !isChart ? [address] : [];
    });
  const gather = () => {
    const services = new Map<string, RepoService>();
    return {
      services,
      add(known: Known, place: string, apps: number, name = known.find.name ?? known.rules.entry.name) {
        const id = `${known.rules.entry.id}@${place}`;
        const before = services.get(id);
        if (before) before.apps += apps;
        else services.set(id, { ...known, id, name, apps, signature: place });
      },
    };
  };
  const split = (all: readonly Rules[]) => {
    const { services, add } = gather();
    const rest: string[] = [];
    for (const repo of reposNow()) {
      const known = knownPlace(repo, all);
      if (known) add(known, known.address ? bareAddress(known.address) : hostsOfRepos([repo])[0]!.host, 1);
      else rest.push(repo);
    }
    return { services, add, rest };
  };

  return {
    known: (all: readonly Rules[]): RepoService[] => [...split(all).services.values()],
    async look(all: readonly Rules[], found: readonly Placed[], scene: Scene): Promise<RepoServices> {
      const { services, add, rest } = split(all);
      const own = new Map<string, number>();
      const mine = found.filter(({ match }) => match.rules.plugin.git);
      const unknown: RepoHost[] = [];
      for (const place of hostsOfRepos(rest)) {
        const owner = ownerOf(
          place,
          mine.map(({ match }) => match),
          scene,
        );
        if (owner) own.set(matchKey(owner), (own.get(matchKey(owner)) ?? 0) + place.apps);
        else unknown.push(place);
      }
      const plain = restPlace(all);
      const asked = await inTurn(unknown, AT_ONCE, (place) => answerOf(place, all).catch(() => null));
      for (const [index, place] of unknown.entries()) {
        const answered = asked[index];
        if (!answered) {
          const apps = plain ? await withoutCharts(place) : 0;
          if (plain && apps) add({ ...plain, address: ownAddress(place) }, shownHost(place), apps, place.host);
          continue;
        }
        const twin = await twinOf(answered, mine);
        if (twin) own.set(twin, (own.get(twin) ?? 0) + place.apps);
        else {
          const { rules, find, address } = answered;
          add({ rules, find, address }, bareAddress(address), place.apps);
        }
      }
      return { services: [...services.values()], own };
    },
  };
};
