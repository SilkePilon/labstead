import { setTimeout as rest } from 'node:timers/promises';
import type { Log } from '../../core.ts';
import { knock } from '../apps/probe.ts';
import { reach } from '../apps/reach.ts';
import { type Rules, viaOf } from '../apps/rules.ts';
import { addressName } from '../creds.ts';
import { type Search, type Spotted, searchNets } from '../network/search.ts';
import { findNets } from '../network/subnets.ts';
import { inTurn } from '../work.ts';
import { findDomains, findNames, labelsOf, type Names, realNames } from './domains.ts';
import { type Home, type Hosts, readHosts, spotsOf } from './spots.ts';

const PLUGINS_AT_ONCE = 4;
const KNOCKS_AT_ONCE = 32;
const KNOCK_MS = 700;
const GATHER_MS = 200;
const AGAIN = 20_000;
const NETWORK_AGAIN = 2 * 60_000;
const LIMIT = 3 * 60_000;

interface Needs {
  log: Log;
  rules(): Rules[];
  home(): Home;
  isOpen(plugin: string): boolean;
  found(one: Spotted): Promise<void>;
  isSearching(): boolean;
  names?: Names;
  knock?: typeof knock;
  reach?: typeof reach;
  search?: (search: Search) => Promise<void>;
}
interface Tried {
  near: number;
  hosts: string;
  network: number;
}

const canSeek = ({ entry, plugin, finds }: Rules) => {
  const via = plugin.connect?.via ?? 'http';
  const field = addressName(entry);
  return (
    !entry.needs &&
    field !== undefined &&
    entry.connect?.fields[field]?.default === undefined &&
    (via === 'http' ? finds.some(({ probe }) => probe) : via === 'mqtt')
  );
};

export function createSeeker({ log, rules, home, isOpen, found, isSearching, ...parts }: Needs) {
  const { names = realNames(), knock: touch = knock, reach: look = reach, search = searchNets } = parts;
  const tried = new Map<string, Tried>();
  const wanted = new Map<string, boolean>();
  let working: Promise<void> | undefined;
  let stopper = new AbortController();

  async function lookNear(one: Rules, hosts: Hosts, places: Map<string, string>): Promise<Spotted | undefined> {
    const via = viaOf(one);
    for (const find of one.finds.filter(({ probe }) => probe || via !== 'http')) {
      const all = spotsOf(find, hosts, places, via === 'http');
      const answers = await inTurn(all, KNOCKS_AT_ONCE, ({ host, port }) =>
        touch(host, port, KNOCK_MS, stopper.signal),
      );
      const open = all.filter((_, index) => answers[index] === 'open');
      const reached = open.length ? await look(open, find, via) : null;
      if (!reached) continue;
      const { address, spot } = reached;
      return { rules: one, find, host: places.get(spot.host) ?? spot.host, address };
    }
    return undefined;
  }

  async function seek(batch: Map<string, boolean>): Promise<void> {
    const now = home();
    const hosts = readHosts(now);
    const mark = hosts.hosts.join();
    const isDue = ({ entry: { id } }: Rules) => {
      const last = tried.get(id);
      return !last || last.hosts !== mark || Date.now() - last.near > AGAIN;
    };
    const due = rules().filter((one) => batch.has(one.entry.id) && canSeek(one) && isOpen(one.entry.id));
    const near = due.filter(isDue);
    const left = new Set(due);
    const domains = near.length ? await findDomains(hosts.ips, hosts.domains, names) : [];
    await inTurn(near, PLUGINS_AT_ONCE, async (one) => {
      const { id } = one.entry;
      tried.set(id, { network: 0, ...tried.get(id), near: Date.now(), hosts: mark });
      const places = await findNames(labelsOf(id, one.finds), domains, names);
      const hit = await lookNear(one, hosts, places);
      if (!hit || stopper.signal.aborted) return;
      left.delete(one);
      await found(hit);
    });
    const far = [...left].filter(
      ({ entry: { id } }) => batch.get(id) && Date.now() - (tried.get(id)?.network ?? 0) > NETWORK_AGAIN,
    );
    if (!far.length || isSearching() || stopper.signal.aborted) return;
    for (const { entry } of far) tried.set(entry.id, { ...tried.get(entry.id)!, network: Date.now() });
    const { around, machines } = now;
    const ips = machines.flatMap((machine) => (machine as { ips?: string[] }).ips ?? []);
    let line = Promise.resolve();
    await search({
      ...{ rules: far, nets: findNets(around, ips), own: new Set(around.nets.map(({ address }) => address)) },
      signal: AbortSignal.any([stopper.signal, AbortSignal.timeout(LIMIT)]),
      found: (one) => {
        line = line.then(() => found(one));
      },
    });
    await line;
  }

  return {
    seek(plugins: string[], network: boolean): Promise<void> {
      for (const id of plugins) wanted.set(id, network || wanted.get(id) === true);
      working ??= (async () => {
        while (wanted.size && !stopper.signal.aborted) {
          await rest(GATHER_MS);
          const batch = new Map(wanted);
          wanted.clear();
          await seek(batch).catch((error) => log.warn('Addresses could not be searched', { error }));
        }
      })().finally(() => {
        working = undefined;
      });
      return working;
    },
    forget: (plugin: string) => void tried.delete(plugin),
    async stop() {
      stopper.abort();
      await working?.catch(() => {});
      stopper = new AbortController();
    },
  };
}
