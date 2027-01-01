import type { Connection, Discovery, Found, ImportOffer, ImportPreview } from '@labstead/protocol';
import type { Imported, Item, Json } from '@labstead/sdk';
import type { Core, Module, Who } from '../core.ts';
import { messageOf, Problem } from '../problem.ts';
import { product } from '../product.ts';
import { createFinder, type Entry } from './apps/finder.ts';
import { fitsImage } from './apps/images.ts';
import type { Scene } from './apps/places.ts';
import { type App, findsOf, type Part, type Rules } from './apps/rules.ts';
import { type Around, findOwnPart, lookAround } from './around.ts';
import { addressName, fitFields } from './creds.ts';
import { tools } from './importers/index.ts';
import { type Tool, Unreadable } from './importers/types.ts';
import { type CheckStore, createApply, readLinks } from './imports/apply.ts';
import { createGather } from './imports/gather.ts';
import { makePlan, type Plan, type PlannedConnection, previewOf } from './imports/plan.ts';
import { createInside } from './inside.ts';
import { type Spotted, searchNets } from './network/search.ts';
import { findNets } from './network/subnets.ts';
import { createMaker, createPageAdder, refreshPages } from './pages/maker.ts';
import type { Home } from './platforms/facts.ts';
import { createPlatforms } from './platforms/index.ts';
import type { Names } from './seek/domains.ts';
import { createSeeker } from './seek/index.ts';
import { inTurn } from './work.ts';

const SOON = 400;
const LATER = 4000;
const PAGES = 500;
const PAGES_LATER = 5000;
const SETTLES = 3_600_000;
const TELL = 250;
const SWEEP_LIMIT = 4 * 60_000;
const JOIN = 'joinNetwork';
const JOIN_WAIT = 20_000;

const migrations = [
  {
    id: 'discovery-1',
    sql: `
      CREATE TABLE discovery_found (id TEXT PRIMARY KEY, ignored INTEGER NOT NULL DEFAULT 0, hint INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID;
      CREATE TABLE discovery_imports (id TEXT PRIMARY KEY, time INTEGER NOT NULL) WITHOUT ROWID;
    `,
  },
  {
    id: 'discovery-pages',
    sql: 'CREATE TABLE discovery_pages (made INTEGER PRIMARY KEY) WITHOUT ROWID;',
  },
  {
    id: 'discovery-left',
    sql: 'CREATE TABLE discovery_left (plugin TEXT PRIMARY KEY) WITHOUT ROWID;',
  },
];
export interface DiscoveryOptions {
  checks?: CheckStore;
  around?: Around;
  names?: Names;
  ready?: () => boolean;
}

const letters = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
const sameName = (one: string, other: string) => letters(one) === letters(other);
const passing = new Set(['name', 'refused', 'connect', 'certificate', 'changed', 'timeout', 'limit', 'service']);
const isPassing = (code: string | undefined) => code !== undefined && passing.has(code);

export const createDiscovery = (core: Core, options: DiscoveryOptions = {}): Module => {
  core.db.migrate(migrations);
  const log = core.log('discovery');
  const around = options.around ?? lookAround();
  const ready = options.ready ?? (() => (core.settings as { ready?: () => boolean }).ready?.() ?? false);
  const notes = new Map(
    core.db
      .all<{ id: string; ignored: number; hint: number }>('SELECT id, ignored, hint FROM discovery_found')
      .map(({ id, ...note }) => [id, note]),
  );
  const imported = new Map(
    core.db
      .all<{ id: string; time: number }>('SELECT id, time FROM discovery_imports')
      .map(({ id, time }) => [id, time]),
  );
  const checks: CheckStore | undefined = options.checks ?? core.checks;
  const image = new RegExp(`(^|/)${product.name}(:|@|$)`, 'i');
  const stops: (() => void)[] = [];
  const network: Discovery['network'] = { state: 'never', done: null };
  const tried = new Set<string>();
  const left = new Set(
    core.db.all<{ plugin: string }>('SELECT plugin FROM discovery_left').map(({ plugin }) => plugin),
  );
  let busy = 0;
  let at: number | null = null;
  let hasLabels = false;
  let sweeping: AbortController | undefined;

  const rules = (): Rules[] =>
    core.plugins.catalog().flatMap(({ id }) => {
      const one = core.plugins.loaded(id);
      return one ? [{ ...one, finds: findsOf(one.plugin) }] : [];
    });
  const ownPart = () => findOwnPart(around, core.items.all('part') as Part[], image);
  const scene = (): Scene => {
    const own = ownPart();
    return { around, machines: core.items.all('machine'), routes: core.items.all('route'), ...(own ? { own } : {}) };
  };
  const timers = new Set<NodeJS.Timeout>();
  const soon = (ms: number, run: () => void) => {
    let timer: NodeJS.Timeout | undefined;
    return () => {
      if (timer) return;
      timer = setTimeout(() => {
        timers.delete(timer!);
        timer = undefined;
        run();
      }, ms);
      timer.unref();
      timers.add(timer);
    };
  };
  const tell = soon(TELL, () => core.live.again('discovery'));
  const platforms = createPlatforms({ core, log, around, rules, changed: tell });
  const finder = createFinder({ core, log, rules, scene, tell });
  const inside = createInside(core);
  const gather = createGather(core, inside);
  const apply = createApply({ core, checks });
  const maker = createMaker(core);
  core.boards.maker(maker);

  const during = async <T>(work: () => Promise<T>): Promise<T> => {
    busy++;
    tell();
    try {
      return await work();
    } finally {
      busy--;
      if (!busy) at = Date.now();
      tell();
    }
  };
  const save = (id: string, change: { ignored?: number; hint?: number }) => {
    const next = { ignored: 0, hint: 0, ...notes.get(id), ...change };
    notes.set(id, next);
    core.db.run(
      'INSERT INTO discovery_found (id, ignored, hint) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET ignored = excluded.ignored, hint = excluded.hint',
      ...[id, next.ignored, next.hint],
    );
    tell();
  };

  const canJoin = () => {
    const own = ownPart();
    const source = own?.from.find(({ plugin }) =>
      core.plugins.loaded(plugin)?.entry.actions.some(({ id, on }) => id === JOIN && on === 'part'),
    );
    return own && source ? { own, action: `${source.plugin}.${JOIN}` } : undefined;
  };
  const bareImage = (image: string) => image.split(/[:@]/)[0];
  const isHelper = ({ app, part, rules }: Pick<Entry, 'app' | 'part'> & { rules: Pick<Entry['rules'], 'entry'> }) =>
    Boolean(
      app?.image &&
        part?.image &&
        bareImage(part.image) !== bareImage(app.image) &&
        !sameName(app.name, rules.entry.name),
    );
  const nameOf = ({ id, name, app, part, signature, rules: { entry: plugin } }: Entry) => {
    if (!app) {
      const twins = [...finder.entries.values()].some((other) => other.id !== id && name && other.name === name);
      return twins ? `${name} on ${signature}` : (name ?? plugin.name);
    }
    return isHelper({ app, part, rules: { entry: plugin } }) ? `${plugin.name} in ${app.name}` : app.name;
  };
  const unlocksOf = ({ app, part, rules: { finds } }: Entry) => {
    const item = part ?? app;
    if (!app || !item) return [];
    const all = finds.flatMap(({ unlock }) => unlock ?? []).filter(({ run }) => !run || inside.canRun(item));
    return inside.canRead(item) || (inside.canLook(item) && all.every(({ file }) => !file)) ? all : [];
  };
  const toFound = (entry: Entry, join: boolean): Found => {
    const { entry: plugin } = entry.rules;
    const note = notes.get(entry.id);
    const logo = entry.find.logo ?? plugin.logo ?? entry.app?.logo;
    const unlocks = unlocksOf(entry);
    const makes = unlocks.find((rule) => rule.makes)?.makes;
    const machine = entry.part?.machine ?? entry.app?.machines?.[0];
    return {
      ...{ id: entry.id, plugin: plugin.id, name: nameOf(entry), where: entry.where },
      ...(logo ? { logo } : {}),
      ...(entry.address ? { address: entry.address } : {}),
      ...(entry.apps ? { apps: entry.apps } : {}),
      ...(entry.app ? { app: entry.app.id } : {}),
      ...(machine ? { machine } : {}),
      unlock: unlocks.length > 0,
      ...(makes ? { makes } : {}),
      needs: finder.needsOf(entry),
      ...(entry.join ? { join: { network: entry.join, ready: join } } : {}),
      ...(entry.closed ? { closed: entry.closed } : {}),
      ...(entry.opens === undefined ? {} : { opens: entry.opens }),
      ...(isHelper(entry) ? { helper: entry.app!.name, fresh: false } : { fresh: note?.hint === 1 }),
      state: finder.connectionFor(entry) ? 'connected' : note?.ignored ? 'ignored' : 'new',
    };
  };
  const partOf = (tool: Tool): Part | undefined => {
    const parts = (core.items.all('part') as Part[]).filter((part) =>
      tool.images.some((wanted) => fitsImage(part.image, wanted)),
    );
    return parts.find(({ state }) => state === 'running') ?? parts[0];
  };
  const offers = (): ImportOffer[] => {
    const own = tools.map((tool): ImportOffer => {
      const part = partOf(tool);
      const canRead =
        tool.id === 'labels'
          ? hasLabels
          : part !== undefined &&
            (tool.upload === undefined || tool.files.length > 0) &&
            (tool.files.length === 0 || inside.canRead(part));
      return {
        ...{ id: tool.id, name: tool.name, logo: tool.logo, about: tool.about, ready: canRead },
        ...(part?.app ? { app: part.app } : {}),
        files: [...(tool.upload ?? []), ...tool.files].map(({ name, what }) => ({ name, what })),
        done: imported.get(tool.id) ?? null,
      };
    });
    const more = core.plugins.providers('importer').flatMap(({ plugin, connection }): ImportOffer[] => {
      const one = core.plugins.loaded(plugin);
      if (!one?.plugin.importer) return [];
      const id = `plugin:${connection}`;
      const { name, logo } = one.entry;
      return [
        {
          id,
          name,
          ...(logo ? { logo } : {}),
          about: one.plugin.importer.what,
          ready: true,
          files: [],
          done: imported.get(id) ?? null,
        },
      ];
    });
    return [...own.sort((a, b) => Number(b.ready) - Number(a.ready)), ...more];
  };
  const home = (): Home => ({
    machines: core.items.all('machine') as Home['machines'],
    apps: core.items.all('app') as App[],
    parts: core.items.all('part') as Part[],
    matches: finder.matches(),
    labelOf: (kind, field, value) => core.items.kind(kind)?.fields[field]?.choices?.[value],
  });
  const read = (who: Who): Discovery => {
    if (core.access.rule(who.me, 'plugins') !== 'allow')
      return {
        busy: false,
        at,
        network: { state: 'never', done: null },
        main: null,
        platforms: [],
        found: [],
        imports: [],
      };
    const join = canJoin() !== undefined;
    const entries = [...finder.entries.values()];
    const spots = new Map(
      entries.filter(({ where }) => where === 'network').map((entry) => [entry.rules.entry.id, entry.id]),
    );
    return {
      busy: busy > 0,
      at,
      network: { ...network },
      ...platforms.read(home(), spots),
      found: entries
        .map((entry) => toFound(entry, join))
        .sort(
          (a, b) => Number(a.helper !== undefined) - Number(b.helper !== undefined) || a.name.localeCompare(b.name),
        ),
      imports: offers(),
    };
  };

  async function connectEntry(entry: Entry, who: Who | null): Promise<Connection> {
    const { entry: plugin } = entry.rules;
    if (plugin.needs) {
      await core.plugins.turn(plugin.id, true);
      const made = finder.connectionFor(entry);
      if (!made) throw new Problem(409, 'needed', `${plugin.name} needs a connection of ${plugin.needs}`);
      return made;
    }
    const { fields, missing } = fitFields(plugin, { address: entry.address });
    if (missing.length)
      throw new Problem(422, 'input', `${plugin.connect?.fields[missing[0]!]?.label ?? missing[0]} is missing`);
    return core.plugins.connect({
      plugin: plugin.id,
      fields,
      from: who ? 'user' : 'found',
      ...(entry.app ? { app: entry.app.id } : {}),
    });
  }

  const trying = new Set<string>();
  async function tryEntry(entry: Entry, mayConnect: boolean): Promise<void> {
    if (trying.has(entry.id) || finder.connectionFor(entry)) return;
    trying.add(entry.id);
    await openEntry(entry, mayConnect).finally(() => trying.delete(entry.id));
  }
  async function openEntry(entry: Entry, mayConnect: boolean): Promise<void> {
    tried.add(entry.id);
    const { entry: plugin } = entry.rules;
    if (plugin.needs && !core.plugins.connections().some((one) => one.plugin === plugin.needs))
      return void tried.delete(entry.id);
    try {
      if (!plugin.needs) {
        const who: Who = { me: core.access.system('automation'), site: '' };
        const { fields } = fitFields(plugin, { address: entry.address });
        const test = await core.api.call('connections.test', { plugin: plugin.id, fields, app: entry.app?.id }, who);
        if (test.same !== undefined) {
          entry.same = test.same;
          return tell();
        }
        if (test.ok || !isPassing(test.code)) entry.opens = test.ok;
        tell();
        if (!test.ok)
          return log.info('An app was found but does not open without a key', {
            app: entry.app?.id,
            plugin: plugin.id,
          });
      }
      if (mayConnect) await connectEntry(entry, null);
    } catch (error) {
      log.warn('An app was found but could not be connected', {
        app: entry.app?.id,
        plugin: plugin.id,
        error: messageOf(error),
      });
    }
  }
  async function connectOpen(): Promise<void> {
    const open = [...finder.entries.values()].filter((entry) => {
      const reachable =
        entry.address !== undefined ||
        entry.rules.entry.needs !== undefined ||
        addressName(entry.rules.entry) === undefined;
      return (
        reachable &&
        !['network', 'git'].includes(entry.where) &&
        !tried.has(entry.id) &&
        !notes.get(entry.id)?.ignored &&
        finder.needsOf(entry).length === 0 &&
        !finder.connectionFor(entry)
      );
    });
    await inTurn(open, 3, (entry) => tryEntry(entry, !ready()));
  }
  async function lookForLabels(): Promise<void> {
    const parts = (core.items.all('part') as Part[]).filter((part) => inside.canLook(part));
    if (!parts.length) return;
    const containers = await gather.containers({ me: core.access.system('automation') });
    const found = tools.find(({ id }) => id === 'labels')!.read({ files: {}, variables: {}, containers });
    hasLabels = Boolean(found.links?.length || found.connections?.length || found.rules?.length);
    tell();
  }
  let reviewing: Promise<void> | undefined;
  let again = false;
  const review = (force = false): Promise<void> => {
    if (reviewing) {
      again = true;
      return reviewing;
    }
    reviewing = during(async () => {
      do {
        again = false;
        const before = new Set(notes.keys());
        await finder.review(force);
        for (const { id } of finder.entries.values()) if (!before.has(id)) save(id, { hint: ready() ? 1 : 0 });
        await connectOpen();
        await lookForLabels().catch((error) => log.debug('Labels could not be read', { error }));
      } while (again);
    }).finally(() => {
      reviewing = undefined;
    });
    return reviewing;
  };
  const failed = (error: unknown) => log.error('Discovery failed', { error });

  const ipsOf = (machine: Item) => (machine as Item & { ips?: string[] }).ips ?? [];
  const isAt = ({ app, part }: Entry, host: string) =>
    core.items.all('machine').some((machine) => {
      const { id, platform } = machine as Item & { platform?: string };
      const isSame = part?.machine === id || app?.machines?.includes(id) || (platform && platform === app?.platform);
      return isSame && ipsOf(machine).includes(host);
    });
  function addFound({ rules: one, find, host, address }: Spotted): Entry {
    const app = core.items.find('app', { address }) as App | undefined;
    const id = `${one.entry.id}@${app ? app.id : host}`;
    const silent = [...finder.entries.values()].filter(
      (entry) => entry.rules.entry.id === one.entry.id && !entry.address && isAt(entry, host),
    );
    const known = finder.entries.get(id) ?? (silent.length === 1 ? silent[0] : undefined);
    if (known) {
      if (!known.address) {
        known.address = address;
        delete known.join;
        tell();
      }
      return known;
    }
    const entry: Entry = {
      ...{ id, rules: one, find, address, where: 'network', signature: '', triedAt: Date.now() },
      ...(app ? { app } : {}),
    };
    finder.add(entry);
    if (!notes.has(id)) save(id, {});
    return entry;
  }

  async function searchNetwork(): Promise<void> {
    if (sweeping) return;
    sweeping = new AbortController();
    const nets = findNets(around, core.items.all('machine').flatMap(ipsOf));
    const show = (done: number | null, state: Discovery['network']['state']) => {
      Object.assign(
        network,
        { done, state },
        nets.length ? { range: nets.map((net) => `${net}.0/24`).join(', ') } : {},
      );
      tell();
    };
    show(0, 'busy');
    try {
      await during(() =>
        searchNets({
          ...{ rules: rules(), nets, own: new Set(around.nets.map(({ address }) => address)) },
          signal: AbortSignal.any([sweeping!.signal, AbortSignal.timeout(SWEEP_LIMIT)]),
          progress: (done) => show(done, 'busy'),
          found: addFound,
        }),
      );
    } finally {
      sweeping = undefined;
      show(null, 'done');
    }
  }

  const leave = (plugin: string) => {
    left.add(plugin);
    core.db.run('INSERT OR IGNORE INTO discovery_left (plugin) VALUES (?)', plugin);
  };
  const comeBack = (plugin: string) => {
    seeker.forget(plugin);
    if (left.delete(plugin)) core.db.run('DELETE FROM discovery_left WHERE plugin = ?', plugin);
  };
  const isOn = (plugin: string) => core.plugins.state(plugin)?.on === true;
  const isOpen = (plugin: string) => !core.plugins.connections().some((one) => one.plugin === plugin);
  async function connectFound(entry: Entry): Promise<void> {
    const { entry: plugin } = entry.rules;
    if (!isOn(plugin.id) || !isOpen(plugin.id) || left.has(plugin.id) || plugin.assistant) return;
    if (finder.needsOf(entry).length === 0) await tryEntry(entry, true);
  }
  const seeker = createSeeker({
    ...{ log, rules, isOpen },
    ...(options.names ? { names: options.names } : {}),
    home: () => ({
      ...{ around, url: core.config.url, connections: core.plugins.connections() },
      ...{ machines: core.items.all('machine'), routes: core.items.all('route') },
      entryOf: (plugin) => core.plugins.loaded(plugin)?.entry,
    }),
    found: (one) => connectFound(addFound(one)),
    isSearching: () => sweeping !== undefined,
  });
  async function seekFor(plugins: string[], wide: boolean): Promise<void> {
    if (core.config.demo) return;
    const entries = [...finder.entries.values()].filter(
      ({ id, address, rules: one }) => address && plugins.includes(one.entry.id) && !notes.get(id)?.ignored,
    );
    for (const entry of entries) await connectFound(entry);
    const known = new Set(entries.map(({ rules: one }) => one.entry.id));
    await seeker.seek(
      plugins.filter((plugin) => !known.has(plugin)),
      wide,
    );
  }

  async function prepare(
    id: string,
    files: Record<string, string> | undefined,
    who: Who,
  ): Promise<{ plan: Plan; name: string }> {
    const actor = { me: who.me };
    let found: Imported;
    let name: string;
    if (id.startsWith('plugin:')) {
      const connection = id.slice(7);
      name = core.plugins.connection(connection)?.name ?? id;
      found = (await core.plugins.call<Json>(
        connection,
        ['importer', 'read'],
        (files ? { files } : {}) as Json,
        actor,
      )) as Imported;
    } else {
      const tool = tools.find((one) => one.id === id);
      if (!tool) throw new Problem(404, 'missing', 'There is no import with this name');
      name = tool.name;
      try {
        found = tool.read(await gather.inputs(tool, partOf(tool), files, actor));
      } catch (error) {
        if (error instanceof Unreadable) throw new Problem(422, 'file', error.message);
        throw error;
      }
    }
    const reached = (plugin: string, app: string) => finder.entries.get(`${plugin}@${app}`)?.address;
    const targets = checks?.list().map(({ target }) => target) ?? [];
    return { name, plan: makePlan(core, found, { links: readLinks(core), checks: targets, reached }) };
  }
  async function test(plan: Plan, who: Who) {
    const tests = new Map<PlannedConnection, { ok: boolean; fault?: string }>();
    await inTurn(
      plan.connections.filter(({ state }) => state === 'open'),
      4,
      async (one) => {
        const answer = await core.api
          .call('connections.test', { plugin: one.entry!.id, fields: one.fields }, who)
          .catch((error) => ({ ok: false, fault: messageOf(error) }));
        tests.set(one, answer);
      },
    );
    return tests;
  }

  core.live.page('discovery', read);
  core.api.handle({
    'discovery.scan': ({ network: wide }, who) => {
      core.audit.add({ who: who.me, what: wide ? 'Searched the network' : 'Searched for apps', result: 'done' });
      tried.clear();
      void platforms
        .check()
        .then(() => review(true))
        .catch(failed);
      if (wide) void searchNetwork().catch(failed);
    },
    'discovery.seek': ({ plugins, network: wide }) => void seekFor(plugins, wide).catch(failed),
    'discovery.ignore': ({ id, ignored }) => save(id, { ignored: ignored ? 1 : 0, hint: 0 }),
    'discovery.join': async ({ id }, who) => {
      const entry = finder.entries.get(id);
      const way = canJoin();
      if (!entry?.join) throw new Problem(404, 'missing', 'This app no longer needs a network');
      if (!way) throw new Problem(409, 'cannot', `Add the network ${entry.join} to the container of ${product.name}`);
      const task = await core.tasks.act(
        { action: way.action, kind: 'part', id: way.own.id, input: { network: entry.join }, approval: false },
        who,
      );
      const ended = await core.tasks.wait(task.id);
      if (ended.state !== 'done') throw new Problem(502, 'task', ended.fault ?? 'The network could not be added');
      const late = Date.now() + JOIN_WAIT;
      while (!ownPart()?.networks?.includes(entry.join) && Date.now() < late)
        await new Promise((done) => setTimeout(done, 250));
      await review(true);
    },
    'connections.unlock': async ({ found }, who) => {
      const entry = finder.entries.get(found);
      if (!entry) throw new Problem(404, 'missing', 'This app was not found again');
      const { entry: plugin } = entry.rules;
      const field = addressName(plugin);
      if (field && !entry.address && !plugin.needs)
        throw new Problem(409, 'address', `${plugin.name} does not answer at a known address`);
      const needs = finder.needsOf(entry);
      const made =
        needs.length && entry.app
          ? await core.plugins.unlock({
              plugin: plugin.id,
              app: entry.app.id,
              by: who.me,
              ...(field && entry.address ? { fields: { [field]: entry.address } } : {}),
            })
          : await connectEntry(entry, who);
      save(found, { ignored: 0, hint: 0 });
      core.audit.add({
        who: who.me,
        what: needs.length
          ? `Read the key of ${entry.app?.name ?? plugin.name} and connected it`
          : `Connected ${plugin.name}`,
        result: 'done',
      });
      return made;
    },
    'boards.ready': () => maker.ready(),
    'imports.preview': async ({ id, files }, who): Promise<ImportPreview> => {
      const { plan } = await prepare(id, files, who);
      return previewOf(plan, await test(plan, who));
    },
    'imports.apply': async ({ id, files }, who) => {
      const { plan, name } = await prepare(id, files, who);
      const tests = await test(plan, who);
      const usable = [...tests].filter(([, { ok }]) => ok).map(([one]) => one);
      const result = await apply({ id: id.replace(/[^\w-]/g, '-'), name }, plan, usable, who);
      const time = Date.now();
      imported.set(id, time);
      core.db.run(
        'INSERT INTO discovery_imports (id, time) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET time = excluded.time',
        id,
        time,
      );
      tell();
      return result;
    },
  });

  return {
    name: 'discovery',
    start() {
      const now = soon(SOON, () => void review().catch(failed));
      const later = soon(LATER, () => void review().catch(failed));
      const addPages = createPageAdder(core, maker);
      let made = core.db.get<{ made: number }>('SELECT made FROM discovery_pages')?.made;
      const renew = () => {
        if (core.config.demo) addPages();
        if (made === undefined && ready()) {
          made = Date.now();
          core.db.run('INSERT INTO discovery_pages (made) VALUES (?)', made);
        }
        const isSettled = !core.config.demo && made !== undefined && Date.now() - made > SETTLES;
        const changed = refreshPages(core, maker, isSettled);
        if (changed) log.debug('Pages were renewed', { changed });
      };
      const quickly = soon(PAGES, renew);
      const calmly = soon(PAGES_LATER, renew);
      const pages = () => (ready() ? calmly : quickly)();
      const lit = new Set(core.plugins.states().flatMap(({ id, on }) => (on ? [id] : [])));
      const seekAll = soon(LATER, () => void seekFor([...lit].filter(isOpen), false).catch(failed));
      stops.push(
        core.bus.on('items', ({ kind }) => {
          if (!core.config.demo && (kind === 'app' || kind === 'part')) (ready() ? later : now)();
          if (kind !== 'check') (core.config.demo ? quickly : pages)();
          if (['app', 'part', 'machine', 'platform'].includes(kind)) tell();
        }),
        core.bus.on('connection', ({ connection, gone }) => {
          if (gone || connection.state === 'connected') pages();
          if (gone && !connection.of && isOn(connection.plugin)) leave(connection.plugin);
          if (!gone && connection.state === 'connected' && !core.config.demo) {
            now();
            seekAll();
          }
          tell();
        }),
        core.bus.on('plugin', ({ state: { id, on } }) => {
          if (!on && lit.delete(id)) comeBack(id);
          if (on && !lit.has(id)) {
            lit.add(id);
            void seekFor([id], true).catch(failed);
          }
          pages();
          tell();
        }),
      );
      if (core.config.demo) return;
      if (!ready())
        void platforms
          .check()
          .then(() => review())
          .catch(failed);
      else void review().catch(failed);
    },
    async stop() {
      for (const stop of stops.splice(0)) stop();
      for (const timer of timers) clearTimeout(timer);
      sweeping?.abort();
      await seeker.stop();
      await reviewing?.catch(() => {});
    },
  };
};
