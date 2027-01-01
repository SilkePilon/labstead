import { resolve } from 'node:path';
import type { Change } from '@labstead/sdk';
import { createStore } from '../../src/store/index.ts';
import { type FakeCore, fakeCore } from '../fake-core.ts';

export const DOCKER = 'docker-1';
const from = [{ plugin: 'docker', connection: DOCKER, id: 'x' }];
const me = { id: 'alex', name: 'Alex', kind: 'user', level: 'owner', can: {}, apps: null };
export const who = { me, site: 'https://home.example' } as never;

export interface Asked {
  machine?: { id: string };
  app: { id: string; services: Record<string, any>[] };
  files?: Change[];
}
export const home = (more: { via?: string; folder?: string; plugins?: object } = {}) => {
  const tasks: { run: Promise<unknown>; notes: string[]; steps: string[] }[] = [];
  const changes = { run: async () => ({ id: 'c1', state: 'done' }), get: () => undefined, list: () => [] };
  const core: FakeCore = fakeCore(':memory:', { changes } as never);
  const loaded = {
    entry: { id: 'docker', name: 'Docker', logo: 'docker' },
    plugin: { connect: { via: more.via ?? 'docker' }, installer: { remove() {}, planRemove() {} } },
  };
  const connections = [{ id: DOCKER, name: 'Home', plugin: 'docker', state: 'connected' }];
  Object.assign(core.plugins, {
    ...{ loaded: () => loaded, connections: () => connections, connection: () => connections[0] },
    ...{ providers: () => [{ plugin: 'docker', connection: DOCKER }], finds: () => [], refresh() {} },
    ...more.plugins,
  });
  Object.assign(core.items, { view: () => undefined });
  Object.assign(core.access, { me: () => me });
  Object.assign(core.tasks, {
    start({ what, run }: { what: string; run: (task: object) => Promise<unknown> }) {
      const notes: string[] = [];
      const steps: string[] = [];
      const signal = new AbortController().signal;
      const work = run({
        id: 't1',
        signal,
        step: (text: string) => steps.push(text),
        note: (text: string) => notes.push(text),
      });
      tasks.push({ run: work, notes, steps });
      return { id: 't1', what };
    },
  });
  const machine = { arch: 'amd64', memorySize: 8 * 2 ** 30, memoryUsed: 2 ** 30, ips: ['192.0.2.10'] };
  core.put('machine', [{ id: 'mini', name: 'mini', from, state: 'online', ...machine }]);
  const plans: Asked[] = [];
  core.answer('installer.plan', (asked: never) => {
    plans.push(asked);
    const { app } = asked as Asked;
    const secret = app.services
      .flatMap(({ variables }) => variables)
      .find((one: { secret?: string }) => one.secret)?.value;
    return { files: [{ path: `/opt/stacks/${app.id}/.env`, before: '', after: `KEY=${secret}\n` }], warnings: [] };
  });
  const module = createStore(core, more.folder ?? resolve(import.meta.dirname, '../../../../store'));
  void module.start?.(core);
  const running = (id: string, image: string, rest: object = {}) => {
    core.put('app', [{ id, name: id, from, state: 'running', ...('gitops' in rest ? rest : {}) }]);
    core.put('part', [{ id: `${id}-1`, name: id, from, app: id, image, state: 'running', ...rest }]);
  };
  return { core, tasks, plans, running, module, from };
};
