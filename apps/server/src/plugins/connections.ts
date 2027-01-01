import { randomBytes, randomUUID } from 'node:crypto';
import type { Connection, PluginEntry } from '@labstead/protocol';
import { Problem } from '../problem.ts';
import { asProblem, readFault } from './faults.ts';
import { aboutKey, asksKey, hasMoved, missingFields, type Split, splitFields } from './fields.ts';
import type { PluginRows, Stored } from './rows.ts';
import { type Around, type Facts, INBOX, instanceOf, Runner } from './runner.ts';
import type { Trial } from './trust.ts';

export interface Wanted {
  id?: string;
  plugin: string;
  name?: string;
  fields: Record<string, string>;
  more?: Record<string, string>;
  app?: string | null;
  machine?: string | null;
  from: Connection['from'];
}
interface Needs {
  around: Around;
  rows: PluginRows;
  trial: Trial;
  entryOf(plugin: string): PluginEntry;
  isOn(plugin: string): boolean;
  gone(connection: Connection): void;
}

export const createConnections = ({ around, rows, trial, entryOf, isOn, gone }: Needs) => {
  const runners = new Map<string, Runner>();
  const tokens = new Map<string, string>();

  const index = (stored: Stored) => {
    const token = stored.secrets[INBOX];
    if (token) tokens.set(token, stored.id);
  };
  const place = (stored: Stored): Runner => {
    const runner = new Runner(stored, around);
    runners.set(stored.id, runner);
    index(stored);
    return runner;
  };
  const freeId = (plugin: string) => {
    let id = plugin;
    for (let number = 2; runners.has(id); number++) id = `${plugin}-${number}`;
    return id;
  };
  const need = (id: string): Runner => {
    const runner = runners.get(id);
    if (!runner) throw new Problem(404, 'missing', 'This connection no longer exists');
    return runner;
  };
  const hiddenOf = (secrets: Record<string, string> = {}) =>
    Object.fromEntries(Object.entries(secrets).filter(([name]) => name.startsWith('__')));

  const withInbox = (stored: Stored): Stored => {
    const { plugin } = around.shelved(stored.plugin)!;
    if (plugin.receiver && !stored.secrets[INBOX]) stored.secrets[INBOX] = randomBytes(32).toString('base64url');
    return stored;
  };
  const save = (stored: Stored) => {
    rows.saveConnection(withInbox(stored));
    index(stored);
  };
  const twinOf = (plugin: string, id: string | undefined, instance: string | undefined) =>
    instance === undefined
      ? undefined
      : [...runners.values()].find(
          ({ stored }) =>
            stored.plugin === plugin && stored.id !== id && !stored.parent && stored.instance === instance,
        );
  const childrenOf = (id: string) => [...runners.values()].filter((runner) => runner.stored.parent === id);

  function remove(id: string): void {
    const runner = need(id);
    for (const child of childrenOf(id)) remove(child.id);
    const { shown } = runner;
    runner.stop();
    runners.delete(id);
    for (const [token, owner] of tokens) if (owner === id) tokens.delete(token);
    rows.dropConnection(id);
    trial.kept.forget(id);
    gone(shown);
  }

  function create(part: Pick<Stored, 'plugin' | 'from'> & Partial<Stored>): Runner {
    const stored: Stored = {
      ...{ id: freeId(part.plugin), name: '', fields: {}, secrets: {}, app: undefined, machine: undefined },
      ...{ parent: undefined, since: around.now() },
      ...part,
    };
    save(stored);
    return place(stored);
  }

  function settle(plugin: string): void {
    const entry = entryOf(plugin);
    const mine = [...runners.values()].filter((runner) => runner.stored.plugin === plugin);
    if (!isOn(plugin)) {
      for (const runner of mine) if (runner.state !== 'off') runner.stop();
      return;
    }
    if (entry.needs) {
      const parents = [...runners.values()].filter((runner) => runner.stored.plugin === entry.needs);
      for (const runner of mine) if (!parents.some(({ id }) => id === runner.stored.parent)) remove(runner.id);
      for (const parent of parents) {
        if (mine.some((runner) => runner.stored.parent === parent.id)) continue;
        create({ plugin, parent: parent.id, from: parent.stored.from });
      }
    } else if (
      mine.length === 0 &&
      (!entry.connect || entry.connect.optional || (missingFields(entry, empty).length === 0 && !asksKey(entry)))
    )
      create({ plugin, from: 'user' });
  }

  const prepare = ({ id, plugin, fields, more }: Pick<Wanted, 'id' | 'plugin' | 'fields' | 'more'>) => {
    const entry = entryOf(plugin);
    const old = id === undefined ? undefined : need(id);
    if (old && old.stored.plugin !== plugin)
      throw new Problem(422, 'input', 'This connection belongs to another plugin');
    const split = splitFields(entry, fields, old?.stored);
    Object.assign(split.secrets, hiddenOf(old?.stored.secrets), more);
    return { entry, old, split };
  };

  async function attempt(
    plugin: string,
    split: Split,
    old: Runner | undefined,
    app = old?.stored.app,
  ): Promise<{ link: string; facts: Facts }> {
    const link = `try-${randomUUID()}`;
    const stored: Stored = {
      ...{ id: old?.id ?? link, plugin, name: '', ...split, app, machine: undefined },
      ...{ parent: old?.stored.parent, from: 'user', since: around.now() },
    };
    trial.begin(link, old?.id);
    try {
      return { link, facts: await new Runner(stored, around, link).probe() };
    } catch (error) {
      trial.drop(link);
      throw aboutKey(error, entryOf(plugin), split);
    }
  }

  return {
    runners,
    need,
    remove,
    childrenOf,
    twin: (stored: Stored, instance: string) =>
      stored.parent === undefined ? twinOf(stored.plugin, stored.id, instance) : undefined,
    byToken: (token: string) => (tokens.has(token) ? runners.get(tokens.get(token)!) : undefined),
    load() {
      for (const stored of rows.connections()) if (around.shelved(stored.plugin)) place(stored);
    },
    settle,
    begin(plugin: string) {
      if (!isOn(plugin)) return;
      for (const runner of runners.values()) if (runner.stored.plugin === plugin) runner.start();
    },

    async test({ id, plugin, fields, app }: Pick<Wanted, 'id' | 'plugin' | 'fields' | 'app'>) {
      const { entry, old, split } = prepare({ id, plugin, fields });
      const [empty] = missingFields(entry, split);
      if (empty !== undefined)
        return { ok: false, fault: `${entry.connect?.fields[empty]?.label ?? empty} is missing` };
      try {
        const { link, facts } = await attempt(plugin, split, old, app ?? undefined);
        trial.drop(link);
        const twin = twinOf(plugin, old?.id, instanceOf(facts));
        if (twin) return { ok: false, fault: `Already connected as ${twin.title}`, same: twin.id };
        const { about, version } = facts;
        return {
          ok: true,
          ...(about ? { about: String(about) } : {}),
          ...(version ? { version: String(version) } : {}),
        };
      } catch (error) {
        const { text, code } = readFault(error);
        return { ok: false, fault: text, code };
      }
    },

    async save(wanted: Wanted): Promise<Runner> {
      const { plugin, name, app, machine, from } = wanted;
      const { entry, old, split } = prepare(wanted);
      if (entry.needs && !old) throw new Problem(422, 'input', `${entry.name} uses the connection of ${entry.needs}`);
      const moved = old !== undefined && hasMoved(entry, old.stored, split);
      const complete = missingFields(entry, split).length === 0;
      let link: string | undefined;
      let facts: Facts | undefined;
      if (complete) {
        try {
          const tried = await attempt(plugin, split, old, app ?? undefined);
          ({ link } = tried);
          facts = tried.facts;
        } catch (error) {
          if (from === 'user') throw asProblem(error);
          if (readFault(error).code === 'login') split.secrets = hiddenOf(split.secrets);
        }
      } else if (from === 'user' && !old) {
        const [first] = missingFields(entry, split);
        throw new Problem(422, 'input', `${entry.connect?.fields[first!]?.label ?? first} is missing`);
      }
      const instance = facts && instanceOf(facts);
      const twin = twinOf(plugin, old?.id, instance);
      if (twin) {
        if (link !== undefined) trial.drop(link);
        throw new Problem(409, 'same', `Already connected as ${twin.title}`);
      }
      const next = {
        ...split,
        ...(link === undefined ? {} : { instance }),
        ...(name === undefined ? {} : { name: name.trim() }),
        ...(app === undefined ? {} : { app }),
        ...(machine === undefined ? {} : { machine }),
      };
      const runner = old ?? create({ plugin, from, ...next });
      if (old) {
        old.stored = { ...old.stored, ...next };
        save(old.stored);
      }
      if (moved) trial.kept.forget(runner.id);
      if (link !== undefined) trial.accept(link, runner.id);
      if (facts) runner.learn(facts);
      return runner;
    },
    saveStored: save,
  };
};
const empty: Split = { fields: {}, secrets: {} };
export type Connections = ReturnType<typeof createConnections>;
