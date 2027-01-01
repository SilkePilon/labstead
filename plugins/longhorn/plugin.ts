import { definePlugin, issue, percent, pool, text, unused, volume } from '@labstead/sdk';
import { copies, rebuild, remove } from './src/act.ts';
import { readDetails, readIssues, readLoose, readPools, readUnused } from './src/items.ts';
import { readStorage } from './src/objects.ts';

const seen = new Map<string, number>();
const since = (id: string): number => {
  const known = seen.get(id) ?? Date.now();
  seen.set(id, known);
  return known;
};

export default definePlugin({
  id: 'longhorn',
  name: 'Longhorn',
  version: '0.1.0',
  what: 'Health and copies of Longhorn volumes',
  about:
    'Shows why a volume is degraded, how its copies are doing and how full the disks of every machine are. Uses the Kubernetes connection.',
  group: 'Storage',
  popular: 28,
  logo: 'longhorn',
  needs: 'kubernetes',
  provides: { volume, pool, unused, issue },
  rank: { volume: 80 },
  finds: { images: ['longhornio/longhorn-manager'], charts: ['longhorn'] },
  connect: {
    test: async (lab) => {
      const { volumes, nodes } = await readStorage(lab);
      return { name: 'Longhorn', about: `${volumes.length} volumes on ${nodes.length} machines` };
    },
  },
  collect: {
    volumes: {
      every: '30s',
      gives: ['volume'],
      details: true,
      run: async (lab) => ({ volume: readDetails(await readStorage(lab)) }),
    },
    storage: {
      every: '1m',
      gives: ['volume', 'pool', 'unused', 'issue'],
      run: async (lab) => {
        const storage = await readStorage(lab);
        return {
          volume: readLoose(storage),
          pool: readPools(storage),
          unused: readUnused(storage),
          issue: readIssues(storage, since),
        };
      },
    },
  },
  actions: {
    rebuild: { on: 'volume', timeout: '5m', run: rebuild },
    remove: { on: 'unused', timeout: '5m', run: remove },
  },
  questions: {
    copies: {
      what: 'On which machines the copies of a volume are and how they are doing',
      on: 'volume',
      output: { machine: text(), state: text(), progress: percent({ optional: true }) },
      list: true,
      run: (lab, { item }) => copies(lab, item!),
    },
  },
});
