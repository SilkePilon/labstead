import type { Connection, Found } from '@labstead/protocol';
import { type Finds, repoAddress } from '@labstead/sdk';
import type { Core, Log } from '../../core.ts';
import { isOnlyInside, noteOfInside } from '../../host/net/inside.ts';
import { addressName, fitFields } from '../creds.ts';
import { createRepoServices, type RepoServices } from '../repos/index.ts';
import { inTurn } from '../work.ts';
import { findSpots, joinable, type Scene } from './places.ts';
import type { Open } from './probe.ts';
import { type Reached, reach } from './reach.ts';
import { type App, type Match, matchApp, type Part, type Rules, viaOf } from './rules.ts';

const AT_ONCE = 6;
const AGAIN = 10 * 60_000;
export interface Entry {
  id: string;
  name?: string;
  rules: Rules;
  find: Finds;
  app?: App;
  part?: Part;
  address?: string;
  join?: string;
  closed?: string;
  same?: string;
  opens?: boolean;
  apps?: number;
  where: Found['where'];
  signature: string;
  triedAt: number;
}
interface Needs {
  core: Core;
  log: Log;
  rules(): Rules[];
  scene(): Scene;
  tell(): void;
  reach?: typeof reach;
  repos?: ReturnType<typeof createRepoServices>;
}

const signatureOf = ({ app, part }: Match, { own }: Scene) =>
  JSON.stringify([app.addresses, app.hosts, part?.image, part?.ports, part?.networks, part?.machine, own?.networks]);
const needsAddress = (rules: Rules) => !rules.entry.needs && addressName(rules.entry) !== undefined;

const hostOf = (address: string | undefined) => address && repoAddress(`${address.replace(/\/+$/, '')}/x`)?.host;

export const createFinder = ({ core, log, rules, scene, tell, reach: look = reach, repos }: Needs) => {
  const repoServices = repos ?? createRepoServices({ core, log });
  const entries = new Map<string, Entry>();
  let matches: Match[] = [];

  function collect(): Match[] {
    const all = rules();
    const parts = new Map<string, Part[]>();
    for (const part of core.items.all('part') as Part[])
      if (part.app) parts.set(part.app, [...(parts.get(part.app) ?? []), part]);
    return (core.items.all('app') as App[]).flatMap((app) => matchApp(app, parts.get(app.id) ?? [], all));
  }
  async function visit(match: Match, id: string, signature: string, now: Scene): Promise<void> {
    const { rules: one, find, app, part } = match;
    const known = entries.get(id);
    let found: Reached | null = null;
    let closed: string | undefined;
    const tunnel: Open = (host, port, signal) =>
      core.plugins.open({ host, port }, app.id, signal).catch((error) => {
        if (isOnlyInside(error)) closed = noteOfInside(error);
        throw error;
      });
    if (needsAddress(one)) {
      found = await look(findSpots(match, now, viaOf(one) === 'http'), find, viaOf(one), tunnel);
      if (!found) log.debug('An app does not answer where it was expected', { app: app.id, plugin: one.entry.id });
    }
    const join = found || !needsAddress(one) ? undefined : joinable(match, now);
    const address = found?.address ?? (known?.signature === signature ? known.address : undefined);
    entries.set(id, {
      ...{ id, rules: one, find, app, signature, triedAt: Date.now() },
      where: part?.type === 'pod' ? 'cluster' : 'container',
      ...(part ? { part } : {}),
      ...(address ? { address } : {}),
      ...(join ? { join } : closed && !address ? { closed } : {}),
    });
    tell();
  }

  function setServices({ services, own }: RepoServices, done: boolean): void {
    const seen = new Set(services.map(({ id }) => id));
    for (const { id, name, rules: one, find, address, apps, signature } of services)
      entries.set(id, {
        ...{ id, name, rules: one, find, apps, where: 'git', signature, triedAt: 0 },
        ...(address ? { address } : {}),
      });
    for (const [id, entry] of entries) {
      if (entry.where === 'git') {
        if (done && !seen.has(id)) entries.delete(id);
      } else if (own.has(id)) entry.apps = own.get(id)!;
      else if (done) delete entry.apps;
    }
    tell();
  }
  const findServices = async (now: Scene) => {
    const found = matches.map((match) => {
      const address = entries.get(`${match.rules.entry.id}@${match.app.id}`)?.address;
      return { match, ...(address ? { address } : {}) };
    });
    setServices(await repoServices.look(rules(), found, now), true);
  };

  const connectionFor = (entry: Entry): Connection | undefined => {
    const mine = core.plugins
      .connections()
      .filter(({ plugin, state }) => plugin === entry.rules.entry.id && state !== 'off');
    if (entry.rules.entry.needs)
      return mine.find((one) => entry.app?.from.some(({ connection }) => connection === one.of)) ?? mine[0];
    const field = addressName(entry.rules.entry);
    if (entry.where === 'git') {
      const usual = field && (entry.rules.entry.connect?.fields[field]?.default as string | undefined);
      const wanted = hostOf(entry.address ?? usual);
      return field ? mine.find((one) => hostOf(one.fields[field] || usual) === wanted) : mine[0];
    }
    return mine.find(
      (one) =>
        one.id === entry.same ||
        (entry.app && one.app === entry.app.id) ||
        (field && entry.address && one.fields[field] === entry.address),
    );
  };

  return {
    entries,
    connectionFor,
    matches: () => matches,
    async review(force = false): Promise<void> {
      matches = collect().filter(({ app }) => app.state !== 'stopped');
      const now = scene();
      const wanted = new Map(matches.map((match) => [`${match.rules.entry.id}@${match.app.id}`, match]));
      for (const [id, { where }] of entries)
        if (!['network', 'git'].includes(where) && !wanted.has(id)) entries.delete(id);
      setServices({ services: repoServices.known(rules()), own: new Map() }, false);
      const due = [...wanted].filter(([id, match]) => {
        const known = entries.get(id);
        const signature = signatureOf(match, now);
        if (!known || force || known.signature !== signature) return true;
        Object.assign(known, { app: match.app, ...(match.part ? { part: match.part } : {}) });
        return !known.address && needsAddress(match.rules) && Date.now() - known.triedAt > AGAIN;
      });
      await inTurn(due, AT_ONCE, async ([id, match]) => {
        try {
          await visit(match, id, signatureOf(match, now), now);
        } catch (error) {
          log.warn('An app could not be looked at', { app: match.app.id, error });
        }
      });
      await findServices(now);
    },
    add(entry: Entry): void {
      entries.set(entry.id, entry);
      tell();
    },
    needsOf(entry: Entry): string[] {
      const { entry: plugin } = entry.rules;
      if (plugin.needs) return [];
      return fitFields(plugin, { address: entry.address }).missing;
    },
  };
};
export type Finder = ReturnType<typeof createFinder>;
