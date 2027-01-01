import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Connection, PluginEntry, PluginState } from '@labstead/protocol';
import { type Boxes, createBoxes, type Value } from '@labstead/sandbox';
import type { Finds, Item, Json, Reply } from '@labstead/sdk';
import { hasSecret } from '@labstead/sdk/runtime';
import type { Actor, Core, Loaded, Module, Plugins } from '../core.ts';
import { createHost, type FindWays } from '../host/index.ts';
import { createTrust } from '../host/trust.ts';
import type { Host } from '../host/types.ts';
import { createSoon } from '../items/soon.ts';
import { messageOf, Problem } from '../problem.ts';
import { createAbilities } from './abilities.ts';
import { createActiveShelf, type Shelved } from './bundles.ts';
import { asHostError, createCallbacks } from './callbacks.ts';
import { createCatalog } from './catalog.ts';
import { asShell, Channel } from './channel.ts';
import { createConnections } from './connections.ts';
import { asProblem } from './faults.ts';
import { pluginsSection } from './file.ts';
import { pluginHandlers } from './handlers.ts';
import { createKeep } from './keep.ts';
import { overhear, readChange } from './notice.ts';
import { createOwnPlugins } from './own.ts';
import { asReply } from './reply.ts';
import { newRights, rightsOf, ruleTable } from './rights.ts';
import { createPluginRows, type StoredState } from './rows.ts';
import { type Around, isStream, type Runner } from './runner.ts';
import { createRuns } from './runs.ts';
import { createSchedule } from './schedule.ts';
import { createSignIns, REFRESH, TOKEN_UNTIL, tokenField } from './signin.ts';
import { DAY, hashOf, MINUTE, readEvery, SECOND } from './time.ts';
import { createTrial } from './trust.ts';
import { createUnlock } from './unlock.ts';
import { findWays } from './ways.ts';
import { createWorkshop } from './workshop.ts';

const BUILT_FOLDER = resolve(import.meta.dirname, '../../../../plugins');
const DEMO = 'demo';
const SEEN_FOR = MINUTE;
const TELL_CHECKED = 5 * MINUTE;
const KEEP_DAYS = 730;

export interface PluginOptions {
  folder?: string;
  live?: boolean;
  host?: (trust: ReturnType<typeof createTrial>['trust'], ways: FindWays) => Host;
}

export const createPlugins = (core: Core, options: PluginOptions = {}): Plugins & { module: Module } => {
  const { folder = BUILT_FOLDER, live = !existsSync(join(folder, '_file.json')) } = options;
  const log = core.log('plugins');
  const now = Date.now;
  const rows = createPluginRows(core);
  const keep = createKeep(core.db);
  const trial = createTrial(createTrust(core.db));
  const copies = join(core.config.data ?? '.', 'repos');
  const ways: FindWays = (app) => findWays(core, connections.runners, app);
  const host = (options.host ?? ((trust, ways) => createHost({ trust, copies, ways })))(trial.trust, ways);
  const schedule = createSchedule();
  const runs = createRuns();
  const signIns = createSignIns(now);
  const states = rows.states();
  const active = new Map<string, Shelved>();
  const problems = new Map<string, string>();
  const shownBefore = new Map<string, { text: string; checked: number }>();
  const ownFolder = join(core.config.data ?? '.', 'plugins');
  const activeShelf = createActiveShelf(join(core.config.data ?? '.', 'active'));
  let lastSeen = now();
  let boxes: Boxes | undefined;
  let loaded = false;

  const openBoxes = (): Boxes =>
    (boxes ??= createBoxes({
      async onHostCall({ scope, box, name, args, signal }) {
        const run = runs.of(scope);
        if (!run) throw new Error('This call has ended');
        const translate = (error: unknown) => {
          const change = readChange(error);
          const { owner } = run.runner;
          if (change) (connections.runners.get(owner.id) ?? owner).changed = change;
          return asHostError(error);
        };
        try {
          const context = run.runner.context(run.actor, run.opening);
          return overhear(await host.call({ box, name, args, signal }, context), translate);
        } catch (error) {
          throw translate(error);
        }
      },
      onLog: ({ plugin, level, text }) =>
        log[live ? level : level === 'error' ? 'warn' : 'debug'](`${plugin}: ${hasSecret(text) ? '…' : text}`),
      onDead(box, error) {
        log.warn('A plugin was stopped', { plugin: box.plugin, reason: messageOf(error) });
        problems.set(box.plugin, messageOf(error));
        for (const runner of connections.runners.values()) runner.died(box, error);
        tellPlugin(box.plugin);
      },
    }));

  const workshop = createWorkshop({ builtFolder: folder, boxes: openBoxes });
  const own = createOwnPlugins({ folder: ownFolder, boxes: openBoxes, workshop });
  const shelvedOf = (id: string) => active.get(id) ?? catalog.get(id);
  const entryOf = (id: string): PluginEntry => {
    const entry = shelvedOf(id)?.entry;
    if (!entry) throw new Problem(404, 'missing', `There is no plugin ${id}`);
    return entry;
  };
  const storedState = (id: string): StoredState => {
    const known = states.get(id);
    if (known) return known;
    const { from } = entryOf(id);
    return usualState(from);
  };
  const usualState = (from: PluginEntry['from']): StoredState => ({
    on: false,
    rights: {},
    accepted: [],
    settings: {},
    refresh: null,
    keep: KEEP_DAYS,
    updates: from === 'own' ? 'ask' : 'auto',
    alerts: true,
  });
  const saveState = (id: string, change: Partial<StoredState>) => {
    const next = { ...storedState(id), ...change };
    states.set(id, next);
    rows.saveState(id, next);
    tellPlugin(id);
  };

  const stateOf = (id: string): PluginState | undefined => {
    const shelved = shelvedOf(id);
    if (!shelved) return undefined;
    const { entry } = shelved;
    const { accepted, rights, declined, ...state } = storedState(id);
    const next = catalog.get(id);
    const defaults = Object.entries(entry.settings).flatMap(([name, { default: value }]) =>
      value === undefined ? [] : [[name, value]],
    );
    const waits = state.on && next && next.hash !== shelved.hash;
    const fault = problems.get(id);
    const mine = [...connections.runners.values()].filter((runner) => runner.stored.plugin === id);
    return {
      ...state,
      id,
      version: entry.version,
      rights: ruleTable(entry, rights),
      settings: { ...Object.fromEntries(defaults), ...state.settings },
      ...(waits
        ? {
            waiting: {
              ...{ version: next.entry.version, rights: newRights(next.entry, accepted) },
              ...(next.hash === declined ? { declined: true as const } : {}),
            },
          }
        : {}),
      ...(fault === undefined ? {} : { fault }),
      memory: mine.reduce((sum, runner) => sum + runner.memory, 0),
    };
  };
  function tellPlugin(id: string): void {
    if (!loaded) return;
    const state = stateOf(id);
    if (!state) return;
    core.live.put('plugins', [state]);
    core.bus.emit('plugin', { state });
  }

  const changed: Around['changed'] = (runner) => {
    const { shown } = runner;
    const { checked, ...rest } = shown;
    const text = JSON.stringify(rest);
    const before = shownBefore.get(shown.id);
    if (before?.text === text && (checked ?? 0) - before.checked < TELL_CHECKED) return;
    shownBefore.set(shown.id, { text, checked: checked ?? 0 });
    core.live.put('connections', [shown]);
    if (before?.text === text) return;
    const wasReady = before !== undefined && (JSON.parse(before.text) as Connection).state === 'connected';
    if (shown.state === 'connected' && problems.delete(shown.plugin)) tellPlugin(shown.plugin);
    core.bus.emit('connection', { connection: shown });
    if (wasReady !== (shown.state === 'connected'))
      for (const child of connections.childrenOf(shown.id)) if (child.state !== 'off') child.start();
  };

  const around: Around = {
    ...{ core, boxes: openBoxes, host, schedule, runs, log, live, now, changed, shelved: shelvedOf, state: stateOf },
    seen: () => core.live.size() > 0 || now() - lastSeen < SEEN_FOR,
    parent: ({ parent }) => (parent === undefined ? undefined : connections.runners.get(parent)),
    callbacks: (runner, actor) => callbacks.of(runner, actor),
    twin: (stored, instance) => connections.twin(stored, instance),
    saved: (stored) => connections.saveStored(stored),
    inbox: (token) => `${core.config.url ?? ''}/in/${token}`,
  };
  const callbacks = createCallbacks(core, keep);
  const readKeys = createUnlock(core, callbacks);
  const connections = createConnections({
    ...{ around, rows, trial, entryOf },
    isOn: (id) => states.get(id)?.on === true,
    gone(connection) {
      shownBefore.delete(connection.id);
      void host.dropCopies(connection.id).catch((error) => log.debug('Copies were not removed', { error }));
      core.live.put('connections', [], [connection.id]);
      core.bus.emit('connection', { connection, gone: true });
    },
  });
  const { able, providers } = createAbilities(core, () => connections);

  const needers = (id: string) =>
    catalog
      .all()
      .filter((entry) => entry.needs === id && states.get(entry.id)?.on)
      .map((entry) => entry.id);

  function settle(id: string): void {
    connections.settle(id);
    for (const needer of needers(id)) settle(needer);
  }

  function learn({ entry, plugin }: Shelved): void {
    const own = Object.values(plugin.provides ?? {}).filter((kind) => entry.kinds.some(({ id }) => id === kind.id));
    if (own.length > 0) core.items.learn(own, entry.id);
  }

  async function use(id: string, shelved: Shelved): Promise<void> {
    active.set(id, live && shelved.entry.from !== 'own' ? shelved : await activeShelf.save(shelved));
    learn(shelved);
  }

  async function turn(id: string, on: boolean, filled = false): Promise<void> {
    const entry = entryOf(id);
    if (on === (states.get(id)?.on === true)) return;
    if (!on) {
      for (const needer of needers(id)) await turn(needer, false);
      saveState(id, { on });
      settle(id);
      active.delete(id);
      await activeShelf.drop(id);
      tellPlugin(id);
      return;
    }
    if (entry.needs) {
      if (!catalog.get(entry.needs))
        throw new Problem(422, 'missing', `${entry.name} needs the plugin ${entry.needs}, which is not installed`);
      await turn(entry.needs, true);
    }
    await use(id, catalog.get(id)!);
    saveState(id, { on, accepted: [...rightsOf(entryOf(id)).keys()], declined: undefined });
    if (!filled) settle(id);
    connections.begin(id);
  }

  async function take(id: string): Promise<void> {
    const next = catalog.get(id);
    if (!next) return;
    await use(id, next);
    problems.delete(id);
    saveState(id, { accepted: [...rightsOf(next.entry).keys()], declined: undefined });
    settle(id);
    connections.begin(id);
  }

  async function consider(id: string): Promise<void> {
    const next = catalog.get(id);
    const state = states.get(id);
    if (!next || !state?.on) return;
    const current = active.get(id);
    if (current?.hash === next.hash) return;
    const trusted = live && next.entry.from !== 'own';
    const wants = newRights(next.entry, state.accepted);
    if (!current || trusted || (state.updates === 'auto' && wants.length === 0)) await take(id);
    else tellPlugin(id);
  }

  const catalog = createCatalog({
    ...{ core, folder, ownFolder, live, workshop, own },
    changed(id, problem) {
      if (problem === undefined) problems.delete(id);
      else problems.set(id, problem);
      void consider(id)
        .then(() => tellPlugin(id))
        .catch((error: unknown) => log.error('A plugin could not be renewed', { plugin: id, error: messageOf(error) }));
    },
  });

  const localize = (args: Json, connection: string): Value => {
    if (args === null || typeof args !== 'object' || Array.isArray(args) || (args as unknown) instanceof Uint8Array)
      return args as Value;
    return Object.fromEntries(
      Object.entries(args).map(([name, value]) => {
        const item = value as unknown as Partial<Item> | null;
        const isItem =
          item !== null && typeof item === 'object' && typeof item.kind === 'string' && Array.isArray(item.from);
        return [name, isItem ? (core.items.view(item.kind!, item.id!, connection) ?? value) : value];
      }),
    ) as Value;
  };
  const signalOf = (actor: Actor, more?: AbortSignal) =>
    actor.signal && more ? AbortSignal.any([actor.signal, more]) : (actor.signal ?? more);

  function link(): void {
    for (const runner of connections.runners.values()) {
      const { stored } = runner;
      if (stored.app !== undefined || runner.state === 'off') continue;
      const { entry } = runner.shelved;
      if (entry.provides.includes('app')) continue;
      const address = Object.entries(entry.connect?.fields ?? {}).find(([, { type }]) => type === 'address')?.[0];
      const at = address && stored.fields[address];
      const found = at ? core.items.find('app', { address: at })?.id : undefined;
      if (found === runner.app) continue;
      runner.app = found;
      changed(runner);
    }
  }

  async function renew(runner: Runner): Promise<void> {
    const { plugin } = runner.shelved;
    const { secrets, fields } = runner.stored;
    const until = Number(secrets[TOKEN_UNTIL] ?? 0);
    const signIn = plugin.connect?.signIn;
    if (!signIn || !secrets[REFRESH] || !until || until - now() > 10 * MINUTE) return;
    const { access, more } = await signIns.renew(signIn, fields, secrets[REFRESH]);
    runner.stored.secrets = { ...secrets, ...more, [tokenField(plugin)]: access };
    connections.saveStored(runner.stored);
    if (runner.state === 'refused') runner.retry();
  }

  async function renewOwn(): Promise<void> {
    for (const { id, source, checked } of rows.sources()) {
      if (now() - checked < DAY || storedState(id).updates === 'off' || source.startsWith('/')) continue;
      rows.saveSource(id, source, now());
      try {
        await catalog.add(source, { mayReplace: (known) => known === id });
        await consider(id);
      } catch (error) {
        log.warn('A plugin could not be checked for a newer version', { plugin: id, error: messageOf(error) });
      }
    }
  }

  const linkSoon = createSoon(2 * SECOND, () => loaded && link());
  const timers: NodeJS.Timeout[] = [];
  let sizes = 0;

  const module: Module = {
    name: 'plugins',
    async start() {
      const kept = await activeShelf.load();
      await catalog.load();
      for (const [id, shelved] of kept) if (states.get(id)?.on) active.set(id, shelved);
      for (const { id } of catalog.all()) learn(shelvedOf(id)!);
      const { demo } = core.config;
      if (demo && catalog.get(DEMO)) await turn(DEMO, true, true);
      connections.load();
      loaded = true;
      if (demo && states.get(DEMO)?.on) await connections.save({ plugin: DEMO, fields: { home: demo }, from: 'user' });
      for (const id of states.keys()) if (states.get(id)!.on) await consider(id);
      for (const id of states.keys()) {
        if (!shelvedOf(id) || !states.get(id)!.on) continue;
        settle(id);
        connections.begin(id);
      }
      core.bus.on('items', ({ kind }) => {
        if (kind !== 'app' && kind !== 'part' && kind !== 'machine') return;
        linkSoon();
      });
      const every = (ms: number, work: () => void) => timers.push(setInterval(work, ms).unref());
      every(SECOND, () => {
        const size = core.live.size();
        if (size > 0) lastSeen = now();
        if (size > 0 && sizes === 0) for (const runner of connections.runners.values()) runner.catchUp();
        sizes = size;
      });
      every(MINUTE, () => {
        for (const id of active.keys()) tellPlugin(id);
        for (const runner of connections.runners.values())
          renew(runner).catch((error: unknown) =>
            log.warn('A sign-in could not be renewed', { connection: runner.id, error: messageOf(error) }),
          );
      });
      every(DAY / 24 + (hashOf(ownFolder) % MINUTE), () => void renewOwn());
    },
    async stop() {
      for (const timer of timers) clearInterval(timer);
      loaded = false;
      linkSoon.stop();
      schedule.close();
      catalog.close();
      host.close();
      await boxes?.close();
      boxes = undefined;
    },
  };

  const plugins: Plugins & { module: Module } = {
    module,
    catalog: () =>
      catalog.all().map((known) => {
        const entry = active.get(known.id)?.entry ?? known;
        return entry.id === DEMO && !core.config.demo ? { ...entry, hidden: true } : entry;
      }),
    loaded(id): Loaded | undefined {
      const shelved = shelvedOf(id);
      return shelved && { entry: shelved.entry, plugin: shelved.plugin };
    },
    states: () => catalog.all().map(({ id }) => stateOf(id)!),
    state: stateOf,
    chosen: (id, right) => states.get(id)?.rights[right],
    connections: () => [...connections.runners.values()].map((runner) => runner.shown),
    connection: (id) => connections.runners.get(id)?.shown,
    secret: (id, field) => connections.runners.get(id)?.stored.secrets[field],
    ...{ able, providers },
    turn: (id, on) => turn(id, on),
    async call(id, path, args, actor, { timeoutMs } = {}) {
      try {
        const how = { actor, signal: actor.signal, ...(timeoutMs === undefined ? {} : { timeoutMs }) };
        return (await connections.need(id).call(path, [localize(args, id)], how)) as never;
      } catch (error) {
        throw asProblem(error);
      }
    },
    async *stream(id, path, args, actor) {
      const controller = new AbortController();
      try {
        const how = { actor, signal: signalOf(actor, controller.signal) };
        const value = await connections.need(id).call(path, [localize(args, id)], how);
        if (isStream(value)) yield* value as AsyncIterable<never>;
        else if (Array.isArray(value)) yield* value as never[];
      } catch (error) {
        throw asProblem(error);
      } finally {
        controller.abort();
      }
    },
    async shell(id, path, args, actor) {
      const controller = new AbortController();
      const input = new Channel();
      try {
        const how = { actor, signal: signalOf(actor, controller.signal) };
        const output = await connections.need(id).call(path, [localize(args, id), input], how);
        if (!isStream(output)) throw new Problem(502, 'answer', 'The terminal did not open');
        return asShell(output as AsyncIterable<Uint8Array>, input, () => controller.abort());
      } catch (error) {
        controller.abort();
        throw asProblem(error);
      }
    },
    async connect(wanted) {
      const wasOff = !states.get(wanted.plugin)?.on;
      if (wasOff) await turn(wanted.plugin, true, Object.keys(wanted.fields).length > 0);
      const runner = await connections.save(wanted).catch(async (error) => {
        if (wasOff) await turn(wanted.plugin, false, false);
        throw error;
      });
      runner.start();
      settle(wanted.plugin);
      for (const needer of needers(wanted.plugin)) connections.begin(needer);
      link();
      return runner.shown;
    },
    open: (place, app, signal) => host.open(place, app, signal),
    refresh: (id, how) => connections.runners.get(id)?.refresh(how),
    complain: (id, fault) => connections.runners.get(id)?.complain(fault ?? undefined),
    async receive(token, request, signal): Promise<Reply> {
      const runner = connections.byToken(token);
      const receiver = runner?.shelved.plugin.receiver;
      if (!runner?.isReady || !receiver) throw new Problem(404, 'missing', 'There is nothing at this address');
      const timeoutMs = Math.min(MINUTE, readEvery(receiver.wait ?? '10s'));
      try {
        return asReply(await runner.call(['receiver', 'handle'], [request as unknown as Value], { timeoutMs, signal }));
      } catch (error) {
        throw asProblem(error);
      }
    },
    finds: () =>
      catalog.all().flatMap(({ id }) => {
        const finds = catalog.get(id)?.plugin.finds;
        return finds === undefined ? [] : [{ plugin: id, finds: Array.isArray(finds) ? finds : [finds] }];
      }),
    async unlock({ plugin, app, fields = {}, name, by }) {
      const item = core.items.one('app', app);
      if (!item) throw new Problem(404, 'missing', 'This app no longer exists');
      const rules = catalog.get(plugin)?.plugin.finds;
      const keys = await readKeys((rules === undefined ? [] : [rules].flat()) as Finds[], item, { me: by });
      if (Object.keys(keys).length === 0) throw new Problem(422, 'missing', `The key of ${item.name} was not found`);
      return plugins.connect({ plugin, name, app, fields: { ...fields, ...keys }, from: 'user' });
    },
  };

  const visible = (who: { me: Parameters<Core['access']['rule']>[0] }, connection: Connection): Connection => {
    if (core.access.rule(who.me, 'plugins') === 'allow') return connection;
    const { inbox: _inbox, changed: _changed, ...rest } = connection;
    return { ...rest, fields: {}, filled: [] };
  };
  core.live.source('plugins', () => plugins.states());
  core.live.source('connections', () => plugins.connections());
  core.live.shape('connections', visible);
  core.settings.section(
    pluginsSection({
      ...{ states: plugins.states, turn },
      usual: (id) => usualState(entryOf(id).from),
      save: (id, { refresh, keep: days, updates, alerts }) => saveState(id, { refresh, keep: days, updates, alerts }),
    }),
  );
  core.api.handle(
    pluginHandlers({
      ...{ core, plugins, catalog, connections, signIns, settle, take, consider, saveState, storedState, entryOf },
      begin: connections.begin,
      trust: {
        list: (id) => trial.kept.list(connections.need(id).owner.id),
        set(id, place, fingerprint) {
          const { owner } = connections.need(id);
          const { changed: change } = owner;
          if (fingerprint === null) trial.kept.forget(owner.id, place);
          else if (change?.place !== place || change.now !== fingerprint)
            throw new Problem(409, 'changed', 'This is not the certificate or key that was seen last. Check it again');
          else trial.kept.remember(owner.id, place, { kind: change.kind, fingerprint });
          owner.changed = undefined;
          host.closeLink(owner.id);
          if (owner.state !== 'off') owner.start();
        },
      },
      sourceOf: (id) => rows.sources().find((one) => one.id === id)?.source,
      source: (id, source) => (source === undefined ? rows.dropSource(id) : rows.saveSource(id, source, now())),
      forget(id) {
        states.delete(id);
        rows.dropState(id);
        problems.delete(id);
        core.live.put('plugins', [], [id]);
      },
    }),
  );
  return plugins;
};
