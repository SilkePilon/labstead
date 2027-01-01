import type { Change, Setup, SetupAnswer } from '@labstead/sdk';
import { afterAll, beforeAll } from 'vitest';
import type { OpenCluster } from './cluster.ts';

export const MB = 2 ** 20;
export const changed = ({ before, after }: Change) => {
  const old = new Set(before.split('\n'));
  return after
    .split('\n')
    .filter((line) => !old.has(line))
    .map((line) => line.trim());
};

export const using = (open: () => Promise<OpenCluster>) => {
  let cluster: OpenCluster;
  beforeAll(async () => {
    cluster = await open();
    cluster.watch();
    const { error } = await cluster.collect('usage');
    if (error) throw error;
  }, 60_000);
  afterAll(() => cluster.close());
  const item = (id: string) => cluster.item('app', id);
  return {
    get cluster() {
      return cluster;
    },
    read: (id: string) => cluster.call<SetupAnswer>('setup.read', { item: item(id) }),
    plan: async (id: string, change: Partial<Setup>) =>
      (await cluster.call<{ files: Change[] }>('setup.plan', { item: item(id), change })).files,
    apply: (id: string, change: Partial<Setup>, files: Change[]) =>
      cluster.call('setup.apply', { item: item(id), change, files }, 200_000),
  };
};
