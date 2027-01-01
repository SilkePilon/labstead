import type { Me, OtherUpdater, UpdateType } from '@labstead/protocol';
import {
  app as appKind,
  type Json,
  machine as machineKind,
  pullRequest as pullKind,
  type RunChunk,
  type SetupAnswer,
  update as updateKind,
} from '@labstead/sdk';
import type { Core, Who } from '../../core.ts';
import { messageOf, Problem } from '../../problem.ts';
import { DAY, HOUR, MINUTE } from '../clock.ts';
import { parseRef } from '../registry/ref.ts';
import type { Store } from '../store.ts';
import type { App, Wanted } from '../types.ts';
import {
  dependabot,
  type Imported,
  importDependabot,
  importRenovate,
  importWatchtower,
  renovate,
  scheduleText,
} from './files.ts';
import { type UpdaterKind, updaters } from './list.ts';

interface Proof {
  files: { address: string; from: string[] }[];
  apps: { id: string; from: string[] }[];
}
interface Known {
  facts: OtherUpdater['facts'];
  steps: string[];
  machines: string[];
  proof: Proof;
  seen: number;
}
export interface Detected extends Known {
  kind: UpdaterKind;
  active: boolean;
  apps: App[];
  files: { address: string; path: string; text: string }[];
  values: Record<string, string>;
  kept?: true;
}
interface Taken {
  id: string;
  name: string;
  at: number;
  files: { address: string; path: string; before: string; after: string }[];
  apps: { id: string; replicas?: number }[];
  machines: string[];
}
export interface OthersOptions {
  wanted(): Wanted[];
  setup(app: App): Promise<SetupAnswer | undefined>;
  import(found: Imported): void;
  changed(): void;
  kinds?: UpdaterKind[];
}

const QUESTION = 'updater';
const RETRY = 5 * MINUTE;
const SETTLED = 2 * MINUTE;
const KEPT_FOR = 7 * DAY;
const opening: ReadonlySet<string> = new Set(['waiting', 'connecting', 'connected']);
const fileTools = { renovate, dependabot };
const connectionsOf = (apps: readonly App[]) => [
  ...new Set(apps.flatMap(({ from }) => from.map(({ connection }) => connection))),
];

export const createOthers = (core: Core, store: Store, now: () => number, options: OthersOptions) => {
  const { kinds = updaters } = options;
  const log = core.log('updates');
  const begun = now();
  const stored = store.value<(Known & { id: string })[]>('others');
  let isSure = stored !== undefined && stored !== null;
  let last: { until: number; sign: string; found: Detected[] } | undefined = isSure
    ? {
        until: 0,
        sign: '',
        found: stored!.flatMap(({ id, ...known }) => {
          const kind = kinds.find((one) => one.id === id);
          return kind ? [{ ...known, kind, active: true, apps: [], files: [], values: {}, kept: true as const }] : [];
        }),
      }
    : undefined;
  let busy: Promise<Detected[]> | undefined;

  const command = async (machine: string, line: string, me: Me) => {
    const source = core.plugins.able('machine', machine, 'run');
    const item = source && core.items.view('machine', machine, source.connection);
    if (!source || !item) return undefined;
    let out = '';
    let code = 0;
    const args = { item, command: line, options: { root: true, timeout: '60s' } } as unknown as Json;
    for await (const chunk of core.plugins.stream<RunChunk>(source.connection, ['runner', 'run'], args, { me })) {
      if ('out' in chunk) out += chunk.out;
      if ('code' in chunk) code = chunk.code;
    }
    return { out, code };
  };
  const system = () => core.access.system('updates');

  const repoAddresses = () => [...new Set(core.items.all(appKind).flatMap(({ repo }) => (repo ? [repo] : [])))];
  const filesOf = async ({ files: names = [], inFolder = [] }: UpdaterKind['signals']) => {
    const found: Detected['files'] = [];
    const unread = new Set<string>();
    for (const address of repoAddresses()) {
      try {
        const place = await core.repos.find(address);
        if (!place) {
          unread.add(address);
          continue;
        }
        const paths = [...names, ...place.folders.flatMap((folder) => inFolder.map((name) => `${folder}/${name}`))];
        for (const { path } of await core.repos.tree(address))
          if (paths.includes(path)) found.push({ address, path, text: await core.repos.read(address, path) });
      } catch {
        unread.add(address);
      }
    }
    return { found, unread };
  };
  const answersOf = async (machine: string): Promise<Record<string, string> | undefined> => {
    const key = `updaters ${machine}`;
    const known = store.cache.get<Record<string, string>>(key, DAY);
    if (known) return known;
    const asked = kinds.flatMap(({ id, signals }) => (signals.machine ? [{ id, check: signals.machine.check }] : []));
    const script = asked.map(({ id, check }) => `echo "== ${id}"; ( ${check} )`).join('; ');
    const out = (await command(machine, script, system()).catch(() => undefined))?.out;
    if (out === undefined) return undefined;
    const answers = Object.fromEntries(
      out
        .split(/^== /m)
        .slice(1)
        .map((block) => [block.slice(0, block.indexOf('\n')).trim(), block.slice(block.indexOf('\n') + 1)]),
    );
    store.cache.set(key, answers);
    return answers;
  };
  const machinesToAsk = () => {
    const waiting = core.items.all(updateKind).filter(({ type }) => type === 'packages');
    const wanted = new Set(waiting.flatMap((one) => [one.machine, ...(one.machines ?? [])]));
    return core.items.all(machineKind).filter(({ id }) => wanted.has(id));
  };
  const machinesOf = async ({ id, signals }: UpdaterKind, before: Detected | undefined) => {
    const { machine } = signals;
    const found = { active: [] as string[], silent: false };
    if (!machine) return found;
    for (const one of machinesToAsk()) {
      const answers = one.state === 'online' ? await answersOf(one.id) : undefined;
      if (one.state === 'online' && !answers) found.silent = true;
      if (answers ? machine.active.test(answers[id] ?? '') : before?.machines.includes(one.id))
        found.active.push(one.id);
    }
    return found;
  };
  const appsOf = ({ image: pattern }: UpdaterKind['signals']) => {
    if (!pattern) return [];
    const parts = Map.groupBy(
      core.items.all('part') as unknown as { app?: string; image?: string; state?: string }[],
      ({ app }) => app,
    );
    return core.items.all(appKind).filter((app) => {
      const own = parts.get(app.id);
      const images = own ? own.filter(({ state }) => state !== 'stopped').map(({ image }) => image) : [app.image];
      return app.state !== 'stopped' && images.some((image) => pattern.test((image && parseRef(image)?.path) || ''));
    });
  };
  const isGone = (from: readonly string[]) =>
    from.every((id) => {
      const connection = core.plugins.connection(id);
      if (!connection || connection.state === 'off') return true;
      return connection.state === 'connected' && core.items.answered(id, 'app');
    });
  const isUnclear = ({ files, apps }: Proof, unread: ReadonlySet<string>) => {
    const addresses = new Set(repoAddresses());
    return (
      files.some(({ address, from }) => unread.has(address) || (!addresses.has(address) && !isGone(from))) ||
      apps.some(({ id, from }) => !core.items.one(appKind, id) && !isGone(from))
    );
  };

  const detect = async (kind: UpdaterKind, before: Detected | undefined): Promise<Detected & { again?: true }> => {
    const { signals, covers } = kind;
    const apps = appsOf(signals);
    const { found: files, unread } = signals.files ? await filesOf(signals) : { found: [], unread: new Set<string>() };
    const on = files.filter(({ text }) => {
      try {
        return fileTools[kind.file!].isOn(text);
      } catch {
        return false;
      }
    });
    const { active: machines, silent } = await machinesOf(kind, before);
    const found = await Promise.all(apps.map(async (app) => ({ app, values: await valuesOf(app) })));
    const isQuiet = (values: Record<string, string>) =>
      signals.quiet?.some(({ name, value }) => value.test(values[name] ?? '')) ?? false;
    const busy = found.filter(
      ({ values }) =>
        !isQuiet(values) && (!signals.needs || Object.keys(values).some((name) => signals.needs!.test(name))),
    );
    const own = busy.length ? busy : found;
    const values: Record<string, string> = Object.assign({}, ...own.map((one) => one.values));
    const quiet = apps.length > 0 && !busy.length;
    const asked = await ask(kind, apps);
    const running = asked?.active ?? (busy.length > 0 && !signals.question);
    const active = on.length > 0 || machines.length > 0 || running;
    const again = silent || unread.size > 0;
    if (!active && before?.active && now() - before.seen < KEPT_FOR && isUnclear(before.proof, unread))
      return { ...before, kept: true, again: true };
    const facts: Detected['facts'] = [];
    if (kind.schedule && apps.length) facts.push({ icon: 'clock', text: scheduleText(values) });
    for (const { path } of on) facts.push({ icon: 'file', text: path });
    if (on.length) {
      const pulls = core.items.all(pullKind).filter(({ author, branch, state }) => {
        const isOwn = author?.toLowerCase().includes(kind.id) || (branch && signals.branch?.test(branch));
        return state === 'pending' && isOwn;
      });
      const place = await core.repos.find(on[0]!.address).catch(() => null);
      if (place?.pulls)
        facts.push({ icon: 'pull', text: `${pulls.length} open ${place.pulls}${pulls.length === 1 ? '' : 's'}` });
    }
    if (machines.length)
      facts.push({ icon: 'server', text: `${machines.length} ${machines.length === 1 ? 'machine' : 'machines'}` });
    if (quiet && !asked) facts.push({ icon: 'bell', text: 'Only sends messages' });
    facts.push(...(asked?.facts ?? []));
    if (apps.length && signals.question && !asked) facts.push({ icon: 'help', text: 'Automatic updates not readable' });
    if (active && covers.includes('app')) facts.push({ icon: 'close', text: 'No checks and no rollback' });
    const updaterApps = busy.map(({ app }) => app);
    const places = core.items.all(appKind).filter(({ repo }) => repo);
    return {
      kind,
      active,
      facts,
      apps: updaterApps,
      files: on,
      machines,
      values,
      steps: active ? stepsFor(kind, { files: on, machines, apps: updaterApps, values }) : [],
      proof: {
        files: on.map(({ address }) => ({
          address,
          from: connectionsOf(places.filter(({ repo }) => repo === address)),
        })),
        apps: updaterApps.map((app) => ({ id: app.id, from: connectionsOf([app]) })),
      },
      seen: now(),
      ...(again && { again }),
    };
  };
  const valuesOf = async (app: App): Promise<Record<string, string>> => {
    const variables = (await options.setup(app).catch(() => undefined))?.setup.variables ?? [];
    return Object.fromEntries(variables.flatMap(({ name, value }) => (value === undefined ? [] : [[name, value]])));
  };
  const ask = async (kind: UpdaterKind, apps: readonly App[]) => {
    for (const { id, questions } of core.plugins.catalog()) {
      if (!questions.some((one) => one.id === QUESTION) || id !== kind.id) continue;
      if (!core.plugins.connections().some((one) => one.plugin === id && one.state === 'connected')) continue;
      const who: Who = { me: system(), site: 'home' };
      const answer = await core.tasks
        .ask({ question: `${id}.${QUESTION}`, ...(apps[0] && { kind: 'app', id: apps[0].id }), input: {} }, who)
        .catch(() => undefined);
      if (answer && typeof answer === 'object' && !Array.isArray(answer))
        return answer as { active?: boolean; facts?: OtherUpdater['facts'] };
    }
    return undefined;
  };

  const importFrom = ({ kind, files, values }: Pick<Detected, 'kind' | 'files' | 'values'>): Imported | undefined => {
    try {
      if (kind.file === 'renovate' && files[0]) return importRenovate(files[0].text);
      if (kind.file === 'dependabot' && files[0]) return importDependabot(files[0].text);
      if (kind.schedule) return importWatchtower(values);
    } catch (fault) {
      log.warn('The rules could not be imported', { updater: kind.id, fault: messageOf(fault) });
    }
    return undefined;
  };
  const stepsFor = (kind: UpdaterKind, parts: Pick<Detected, 'files' | 'machines' | 'apps' | 'values'>) => {
    const rules = importFrom({ kind, ...parts })?.count ?? 0;
    const images = options.wanted().length;
    return [
      ...(rules > 0 ? [`Import ${rules} ${rules === 1 ? 'rule' : 'rules'}`] : []),
      ...parts.files.map(({ path }) => `Disable ${kind.name} in ${path}`),
      ...parts.apps.map(({ name }) => `Stop ${name}`),
      ...(parts.machines.length
        ? [`Disable ${kind.name} on ${parts.machines.length} ${parts.machines.length === 1 ? 'machine' : 'machines'}`]
        : []),
      `Track ${images} ${images === 1 ? 'version' : 'versions'}`,
    ];
  };

  const signOf = () =>
    JSON.stringify([
      repoAddresses().sort(),
      kinds.map(({ signals }) => appsOf(signals).map(({ id }) => id)),
      machinesToAsk().map(({ id, state }) => [id, state]),
    ]);
  const isWaiting = () =>
    core.plugins
      .connections()
      .some(
        ({ id, plugin, state }) =>
          opening.has(state) &&
          core.plugins.loaded(plugin)?.entry.provides.includes('app') === true &&
          !core.items.answered(id, 'app'),
      );
  const save = (found: readonly Detected[]) =>
    store.put(
      'others',
      found.flatMap(({ active, kind, facts, steps, machines, proof, seen }) =>
        active ? [{ id: kind.id, facts, steps, machines, proof, seen }] : [],
      ),
    );
  const look = (fresh = false): Promise<Detected[]> => {
    const sign = signOf();
    if (!fresh && last && now() < last.until && last.sign === sign) return Promise.resolve(last.found);
    busy ??= (async () => {
      const found: Detected[] = [];
      let again = false;
      for (const kind of kinds) {
        const before = last?.found.find((one) => one.kind.id === kind.id);
        const { again: soon, ...one } = await detect(kind, before).catch(
          (fault): Awaited<ReturnType<typeof detect>> => {
            log.debug('An updater could not be checked', { updater: kind.id, fault: messageOf(fault) });
            if (before) return { ...before, kept: true, again: true };
            const nothing = { facts: [], steps: [], apps: [], files: [], machines: [], values: {} };
            return { kind, active: false, ...nothing, proof: { files: [], apps: [] }, seen: 0, again: true };
          },
        );
        found.push(one);
        again ||= soon === true;
      }
      const before = manager();
      last = { until: now() + (again ? RETRY : HOUR), sign, found };
      isSure ||= !isWaiting() || now() - begun > SETTLED;
      if (isSure || keeperOf(found)) save(found);
      const after = manager();
      if (before !== after) {
        log.info('Another service manages the updates now', { before, after });
        options.changed();
      }
      return found;
    })().finally(() => {
      busy = undefined;
    });
    return busy;
  };
  const settle = () => {
    if (isSure || !last || last.sign !== signOf() || (isWaiting() && now() - begun <= SETTLED)) return;
    isSure = true;
    save(last.found);
    options.changed();
  };
  const linked = new Set<string>();
  core.bus.on('connection', ({ connection: { id, plugin, state }, gone }) => {
    if (gone || state !== 'connected') return void linked.delete(id);
    const isNew = !linked.has(id);
    linked.add(id);
    const helps = core.plugins.loaded(plugin)?.plugin.git || kinds.some((kind) => kind.id === plugin);
    if (isNew && helps && last) last.until = 0;
  });
  const keeperOf = (found: readonly Detected[]) =>
    found.find(({ active, kind }) => active && kind.covers.some((type) => type === 'app' || type === 'chart'))?.kind;
  const manager = () => (last && keeperOf(last.found)?.id) ?? (isSure ? 'site' : 'unknown');

  const write = (
    title: string,
    files: Taken['files'],
    me: Me,
    task: { id: string; signal: AbortSignal; step(text: string): void },
  ) =>
    core.changes.run(
      {
        title,
        type: 'settings',
        files: files.map(({ address, ...file }) => ({ ...file, repo: address })),
        merge: true,
      },
      { me, task: task.id, signal: task.signal, step: (text) => task.step(text) },
    );
  const toggle = async (app: App, on: boolean, who: Who, replicas?: number) => {
    if (app.gitops) {
      await core.changes.run(
        {
          title: `${on ? 'Start' : 'Stop'} ${app.name}`,
          type: 'settings',
          edits: [{ id: app.id, change: { replicas: on ? (replicas ?? 1) : 0 } }],
          merge: true,
        },
        { me: who.me },
      );
      return;
    }
    const task = await core.tasks.wait(
      (await core.tasks.act({ action: on ? 'start' : 'stop', kind: 'app', id: app.id, input: {} }, who)).id,
    );
    if (task.state !== 'done')
      throw new Problem(502, 'action', task.fault ?? `${app.name} could not be ${on ? 'started' : 'stopped'}`);
  };

  return {
    look,
    settle,
    manager,
    isUpdater: (image: string) => {
      const path = parseRef(image)?.path ?? '';
      return kinds.some(({ signals }) => signals.image?.test(path));
    },
    forget() {
      if (last) last.until = 0;
    },
    covering(type: UpdateType, machine?: string) {
      return last?.found.find(
        ({ active, kind, machines }) =>
          active &&
          kind.covers.includes(type) &&
          (type !== 'packages' || (machine !== undefined && machines.includes(machine))),
      )?.kind;
    },
    async list(): Promise<OtherUpdater[]> {
      const taken = store.value<Taken | null>('taken');
      return (await look()).map(({ kind, active, facts, steps }) => ({
        id: kind.id,
        name: kind.name,
        ...(kind.logo && { logo: kind.logo }),
        facts,
        active,
        ...(taken?.id === kind.id && !active && { takenAt: taken.at }),
        steps,
      }));
    },
    take(id: string, who: Who) {
      return core.tasks.start({
        what: 'Switch to built-in updates',
        kind: 'change',
        by: who.me,
        timeoutMs: HOUR,
        run: async (task) => {
          const found = (await look(true)).find(({ kind }) => kind.id === id);
          if (!found?.active) throw new Problem(409, 'inactive', 'This update service is not active');
          if (found.kept)
            throw new Problem(
              503,
              'unclear',
              `The settings of ${found.kind.name} could not be read. Retry in a minute`,
            );
          const { kind, files, apps, machines } = found;
          const imported = importFrom(found);
          if (imported?.count) task.step(`Importing ${imported.count} ${imported.count === 1 ? 'rule' : 'rules'}…`);
          const taken: Taken = { id, name: kind.name, at: now(), files: [], apps: [], machines: [] };
          const save = () => store.put('taken', taken);
          if (files.length) {
            task.step(`Disabling ${kind.name}…`);
            const edits = files.map((file) => ({
              address: file.address,
              path: file.path,
              before: file.text,
              after: fileTools[kind.file!].off(file.text) ?? '',
            }));
            for (const address of new Set(edits.map((edit) => edit.address))) {
              const own = edits.filter((edit) => edit.address === address);
              await write(`Switch off ${kind.name}`, own, who.me, task);
              taken.files.push(...own);
              save();
            }
          }
          for (const app of apps) {
            task.step(`Stopping ${app.name}…`);
            await toggle(app, false, who);
            taken.apps.push({ id: app.id, ...(app.replicas && { replicas: app.replicas }) });
            save();
          }
          for (const machine of machines) {
            task.step(`Disabling ${kind.name} on ${core.items.one('machine', machine)?.name ?? machine}…`);
            const answer = await command(machine, kind.signals.machine!.off, who.me);
            if (!answer || answer.code)
              throw new Problem(502, 'machine', `${kind.name} could not be disabled on ${machine}`);
            store.cache.drop(`updaters ${machine}`);
            taken.machines.push(machine);
            save();
          }
          if (imported) options.import(imported);
          const count = options.wanted().length;
          task.step(`Scanning ${count} ${count === 1 ? 'version' : 'versions'}…`);
          await look(true);
          options.changed();
        },
      });
    },
    back(id: string, who: Who) {
      const taken = store.value<Taken | null>('taken');
      if (taken?.id !== id) throw new Problem(409, 'unknown', 'This update service was not switched off here');
      const kind = kinds.find((one) => one.id === id)!;
      return core.tasks.start({
        what: `Switch back to ${kind.name}`,
        kind: 'change',
        by: who.me,
        timeoutMs: HOUR,
        run: async (task) => {
          task.step(`Enabling ${kind.name}…`);
          for (const { address, path, before } of taken.files) {
            const text = await core.repos.read(address, path).catch(() => '');
            const after = text && kind.file === 'renovate' ? renovate.on(text) : before;
            if (after !== text)
              await write(`Switch on ${kind.name}`, [{ address, path, before: text, after }], who.me, task);
          }
          for (const { id: one, replicas } of taken.apps) {
            const app = core.items.one(appKind, one);
            if (app) await toggle(app, true, who, replicas);
          }
          for (const machine of taken.machines) {
            await command(machine, kind.signals.machine!.on, who.me);
            store.cache.drop(`updaters ${machine}`);
          }
          store.put('taken', null);
          await look(true);
          options.changed();
        },
      });
    },
  };
};
export type Others = ReturnType<typeof createOthers>;
