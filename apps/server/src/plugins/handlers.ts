import type { Me, PluginEntry, Trusted } from '@labstead/protocol';
import type { Core, Handlers, Plugins, Who } from '../core.ts';
import { Problem } from '../problem.ts';
import type { Catalog } from './catalog.ts';
import type { Connections } from './connections.ts';
import type { StoredState } from './rows.ts';
import { cleanSettings } from './settings.ts';
import { type SignIns, tokenField } from './signin.ts';

interface Needs {
  core: Core;
  plugins: Plugins;
  catalog: Catalog;
  connections: Connections;
  signIns: SignIns;
  settle(id: string): void;
  begin(id: string): void;
  take(id: string): Promise<void>;
  consider(id: string): Promise<void>;
  saveState(id: string, change: Partial<StoredState>): void;
  storedState(id: string): StoredState;
  entryOf(id: string): PluginEntry;
  sourceOf(id: string): string | undefined;
  source(id: string, source?: string): void;
  forget(id: string): void;
  trust: {
    list(id: string): Trusted[];
    set(id: string, place: string, fingerprint: string | null): void;
  };
}

export const pluginHandlers = (needs: Needs): Handlers => {
  const { core, plugins, catalog, connections, signIns, entryOf, saveState, storedState } = needs;
  const note = ({ me }: Who, what: string, more?: string) =>
    core.audit.add({
      who: { id: me.id, name: me.name, kind: (me as Me).kind },
      what,
      result: 'done',
      ...(more ? { note: more } : {}),
    });
  const connectionName = (id: string) => plugins.connection(id)?.name ?? id;
  const knownRights = (id: string, rights: StoredState['rights'], entry = entryOf(id)) => {
    const known = new Set([
      ...entry.actions.map((action) => action.id),
      ...Object.keys(entry.abilities),
      'use-machines',
    ]);
    const strange = Object.keys(rights).find((right) => !known.has(right));
    if (strange !== undefined) throw new Problem(422, 'input', `${entry.name} has no right ${strange}`);
    return { ...storedState(id).rights, ...rights };
  };

  const added = async (entry: PluginEntry, who: Who, from: string) => {
    await needs.consider(entry.id);
    core.live.put('plugins', [plugins.state(entry.id)!]);
    note(who, `Added the plugin ${entry.name}`, from);
    return { id: entry.id };
  };

  return {
    'plugins.catalog': async () => {
      const entries = plugins.catalog();
      return Promise.all(
        entries.map(async (entry) => ({ ...entry, readme: (await catalog.get(entry.id)?.read())?.readme })),
      );
    },
    'plugins.turn': async ({ id, on }, who) => {
      await plugins.turn(id, on);
      note(who, `${on ? 'Turned on' : 'Turned off'} ${entryOf(id).name}`);
    },
    'plugins.rights': ({ id, rights }, who) => {
      saveState(id, { rights: knownRights(id, rights) });
      note(
        who,
        `Changed the permissions of ${entryOf(id).name}`,
        Object.entries(rights)
          .map((pair) => pair.join(': '))
          .join(', '),
      );
    },
    'plugins.settings': ({ id, settings, ...rest }, who) => {
      const entry = entryOf(id);
      const change: Partial<StoredState> = { ...rest };
      if (settings) change.settings = { ...storedState(id).settings, ...cleanSettings(entry, settings) };
      saveState(id, change);
      if (settings) needs.begin(id);
      else for (const runner of connections.runners.values()) if (runner.stored.plugin === id) runner.catchUp();
      note(who, `Changed the settings of ${entry.name}`);
    },
    'plugins.add': async ({ source, replace }, who) => {
      const from = source.trim();
      const { entry } = await catalog.add(from, {
        mayReplace: (id) => replace === true || needs.sourceOf(id) === from,
      });
      needs.source(entry.id, from);
      return added(entry, who, from);
    },
    'plugins.upload': async ({ name, text, replace }, who) => {
      const { entry } = await catalog.add({ name, text }, { mayReplace: () => replace === true });
      needs.source(entry.id);
      return added(entry, who, name);
    },
    'plugins.decline': ({ id }, who) => {
      const next = catalog.get(id);
      if (!next || !plugins.state(id)?.waiting) throw new Problem(409, 'nothing', 'There is no update to decline');
      saveState(id, { declined: next.hash });
      note(who, `Declined version ${next.entry.version} of ${next.entry.name}`);
    },
    'plugins.remove': async ({ id }, who) => {
      const entry = entryOf(id);
      if (entry.from === 'labstead') throw new Problem(409, 'builtin', 'A built-in plugin can only be turned off');
      await plugins.turn(id, false);
      for (const runner of [...connections.runners.values()])
        if (runner.stored.plugin === id) connections.remove(runner.id);
      await catalog.remove(id);
      needs.source(id);
      needs.forget(id);
      note(who, `Removed the plugin ${entry.name}`);
    },
    'plugins.accept': async ({ id, rights }, who) => {
      const next = catalog.get(id)?.entry;
      if (!next || !plugins.state(id)?.waiting) throw new Problem(409, 'nothing', 'There is no update to approve');
      const merged = knownRights(id, rights, next);
      await needs.take(id);
      saveState(id, { rights: merged });
      note(who, `Approved version ${next.version} of ${next.name}`);
    },

    'connections.test': async ({ plugin, id, fields, app }) => connections.test({ plugin, id, fields, app }),
    'connections.save': async ({ id, plugin, name, fields, app }, who) => {
      const saved = await plugins.connect({ id, plugin, name, fields, app, from: 'user' });
      note(who, `${id === undefined ? 'Connected' : 'Changed the connection'} ${saved.name}`);
      return saved;
    },
    'connections.remove': ({ id }, who) => {
      const name = connectionName(id);
      if (connections.need(id).stored.parent)
        throw new Problem(409, 'needed', 'This connection belongs to another connection');
      connections.remove(id);
      note(who, `Removed the connection ${name}`);
    },
    'connections.trusted': ({ id }) =>
      needs.trust.list(id).map(({ kind, place, fingerprint, subject, issuer, until, since }) => ({
        ...{ kind, place, fingerprint, since },
        ...(subject ? { subject } : {}),
        ...(issuer ? { issuer } : {}),
        ...(until ? { until } : {}),
      })),
    'connections.trust': ({ id, place, fingerprint }, who) => {
      needs.trust.set(id, place, fingerprint);
      const what = fingerprint === null ? 'Forgot' : 'Accepted';
      note(
        who,
        `${what} the certificate or key of ${connectionName(id)}`,
        fingerprint ? `${place} ${fingerprint}` : place,
      );
    },
    'connections.signIn': ({ plugin, fields }) => {
      const found = catalog.get(plugin);
      if (!found) throw new Problem(404, 'missing', `There is no plugin ${plugin}`);
      return signIns.begin(found.plugin, fields);
    },
    'connections.signed': async ({ poll }, who) => {
      const answer = await signIns.check(poll);
      if (typeof answer === 'string') return { state: answer };
      const { plugin, fields, access, more } = answer;
      const field = tokenField(catalog.get(plugin)!.plugin);
      const connection = await plugins.connect({ plugin, fields: { ...fields, [field]: access }, more, from: 'user' });
      note(who, `Connected ${connection.name}`);
      return { state: 'done', connection };
    },
  };
};
