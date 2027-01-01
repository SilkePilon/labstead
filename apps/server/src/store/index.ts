import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { StoreApp } from '@labstead/protocol';
import type { Actor, Core, Module } from '../core.ts';
import { messageOf, Problem } from '../problem.ts';
import { createAround, mainOf } from './around.ts';
import { createFields, readValues } from './fields.ts';
import { readSize, type StoreEntry } from './format.ts';
import { hideIn } from './hide.ts';
import { createInstalling, INSTALL_MS, type Planned } from './install.ts';
import { createMaker } from './make.ts';
import { readStore } from './read.ts';
import { createRemoving } from './remove.ts';
import { createTargets } from './targets.ts';
import { migrations } from './waiting.ts';
import { portsOf, wantsOf, warningsFor } from './warn.ts';

const usualFolder = resolve(import.meta.dirname, '../../../../store');

export const createStore = (core: Core, folder = usualFolder): Module => {
  core.db.migrate(migrations);
  const log = core.log('store');
  const around = createAround(core);
  const targets = createTargets(core, around);
  const fields = createFields(core, around);
  const make = createMaker(around);
  const installing = createInstalling(core, around);
  const remove = createRemoving(core);
  const busy = new Set<string>();
  let kept: StoreEntry[] | undefined;

  const entries = (): StoreEntry[] =>
    (kept ??= existsSync(folder)
      ? readStore(folder, (error) => log.warn('An app of the store was skipped', { reason: messageOf(error) }))
      : []);
  const need = (id: string) => {
    const entry = entries().find((one) => one.id === id);
    if (!entry) throw new Problem(404, 'missing', 'This app is not in the list');
    return entry;
  };
  const show = (entry: StoreEntry): StoreApp => {
    const { id, name, logo = id, group, what, link, processors, memory } = entry;
    const installed = around.installed(entry);
    const image = mainOf(entry).image!;
    const plugin = core.plugins
      .finds()
      .find(({ finds }) => finds.some(({ images }) => images?.some((one) => image.includes(`/${one}:`))))?.plugin;
    return {
      ...{ id, name, logo, group, what, link, arch: processors, memory: Math.round(readSize(memory) / 2 ** 20) },
      ...(plugin ? { plugin } : {}),
      ...(installed ? { installed: installed.id } : {}),
    };
  };
  const plan = async (
    { id, target: place, values: given }: { id: string; target: string; values: Record<string, string> },
    actor: Actor,
  ): Promise<Planned> => {
    const entry = need(id);
    const target = targets.need(entry, place);
    const values = readValues(await fields.list(entry, target), given);
    const made = make(entry, target, values);
    const { files, warnings } = await installing.plan({ target, made }, actor);
    const own = warningsFor(
      entry,
      target,
      { ...values, address: made.address },
      around,
      wantsOf(entry, entries(), around),
    );
    const portIn = (text: string) => /^Port \d+/.exec(text)?.[0];
    const told = new Set(warnings.map(portIn));
    const fresh = own.filter((text) => !portIn(text) || !told.has(portIn(text)));
    return { entry, target, made, files, warnings: [...new Set([...fresh, ...warnings])] };
  };

  core.api.handle({
    'store.apps': () => entries().map(show),
    'store.app': async ({ id, target: place }) => {
      const entry = need(id);
      const list = targets.list(entry);
      const target = list.find((one) => one.id === place) ?? list[0];
      return {
        ...{ app: show(entry), notes: entry.notes, wants: wantsOf(entry, entries(), around) },
        targets: list.map(({ id: one, name, logo, plugin }) => ({ id: one, name, plugin, ...(logo ? { logo } : {}) })),
        fields: target ? await fields.list(entry, target) : [],
      };
    },
    'store.plan': async (input, { me }) => {
      const { files, warnings, made } = await plan(input, { me });
      return { files: hideIn(files, made.hidden), warnings };
    },
    'store.install': async (input, { me }) => {
      const entry = need(input.id);
      const { id, name } = entry;
      const key = `${id} ${input.target}`;
      if (busy.has(key)) throw new Problem(409, 'busy', `${name} is being installed already`);
      busy.add(key);
      let release = () => {};
      const leave = () => {
        busy.delete(key);
        release();
      };
      try {
        const target = targets.need(entry, input.target);
        const values = readValues(await fields.list(entry, target), input.values);
        const ports = portsOf(entry, values);
        const claimed = around.claimed(target.connection);
        const taken = ports.find((port) => claimed.has(port));
        if (taken)
          throw new Problem(409, 'port', `Port ${taken} is for ${claimed.get(taken)}, which is being installed`);
        release = around.claim(key, target.connection, new Map(ports.map((port) => [port, name])));
        return core.tasks.start({
          ...{ what: `Install ${name}`, kind: 'install', by: me, permission: 'install', timeoutMs: INSTALL_MS },
          run: async ({ id: task, signal, step, note }) => {
            try {
              const actor = { me, task, signal, step, note };
              step('Planning…');
              const planned = await plan({ ...input, values }, actor);
              for (const warning of planned.warnings) note(warning);
              return await installing.run(planned, actor);
            } finally {
              leave();
            }
          },
        });
      } catch (error) {
        leave();
        throw error;
      }
    },
    'store.remove': ({ app, data }, { me }) => remove(app, data, me),
  });

  let stop = () => {};
  return {
    name: 'store',
    start() {
      stop = installing.begin();
    },
    stop: () => stop(),
  };
};
