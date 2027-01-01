import type { StoreTarget } from '@labstead/protocol';
import type { Core } from '../core.ts';
import { Problem } from '../problem.ts';
import type { Around, Machine } from './around.ts';
import type { StoreEntry } from './format.ts';

export interface Target extends StoreTarget {
  connection: string;
  machine?: Machine;
  publishes: boolean;
}

const SEPARATOR = ' ';
const staysOnMachine = ({ services }: StoreEntry) =>
  Object.values(services).some(
    ({ folders, devices, network }) =>
      Object.keys(folders).length > 0 || Object.keys(devices).length > 0 || network === 'host',
  );

export const createTargets = (core: Core, around: Around) => {
  const list = (entry: StoreEntry): Target[] =>
    core.plugins.providers('installer').flatMap(({ plugin, connection }) => {
      const loaded = core.plugins.loaded(plugin);
      const state = core.plugins.connection(connection);
      if (!loaded || state?.state !== 'connected') return [];
      const via = loaded.plugin.connect?.via;
      if (Object.values(entry.services).some(({ socket }) => socket) && via !== 'docker') return [];
      const base = { plugin, connection, logo: loaded.entry.logo, publishes: via !== 'kubernetes' };
      const machines = around.machines(connection);
      if (machines.length === 1) return [{ ...base, id: connection, name: machines[0]!.name, machine: machines[0]! }];
      if (!staysOnMachine(entry)) return [{ ...base, id: connection, name: state.name }];
      return machines.map((machine) => ({
        ...base,
        id: `${connection}${SEPARATOR}${machine.id}`,
        name: machine.name,
        machine,
      }));
    });
  return {
    list,
    need(entry: StoreEntry, id: string): Target {
      const found = list(entry).find((one) => one.id === id);
      if (!found) throw new Problem(404, 'target', `${entry.name} cannot be installed there`);
      return found;
    },
  };
};
export type Targets = ReturnType<typeof createTargets>;
