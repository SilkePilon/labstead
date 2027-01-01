import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { createTasks } from '../../src/tasks/index.ts';
import { fakeCore } from '../fake-core.ts';
import { alex } from '../plugins/site.ts';

const open = (path = ':memory:') => {
  const core = fakeCore(path, { audit: { add() {}, read: () => [] } });
  core.tasks = createTasks(core);
  return core;
};
const base = { what: 'Update', kind: 'update' as const, by: alex };

it('shows steps and progress while it runs', async () => {
  const { tasks } = open();
  const gate = Promise.withResolvers<void>();
  const task = tasks.start({
    ...base,
    run: async ({ step, note }) => {
      step('Downloading', 0.1);
      step('Downloading', 0.4);
      step('Installing', 7);
      note('Two files');
      await gate.promise;
      return { ok: true };
    },
  });
  await Promise.resolve();
  expect(tasks.get(task.id)).toMatchObject({ state: 'busy', done: 1, note: 'Two files' });
  expect(tasks.get(task.id)!.steps.map(({ text, state }) => [text, state])).toEqual([
    ['Downloading', 'done'],
    ['Installing', 'busy'],
  ]);
  gate.resolve();
  expect(await tasks.wait(task.id)).toMatchObject({ state: 'done', result: { ok: true } });
});

it('has a time limit, also when the work does not listen', async () => {
  const { tasks } = open();
  const task = tasks.start({ ...base, timeoutMs: 30, run: () => new Promise(() => {}) });
  expect(await tasks.wait(task.id)).toMatchObject({ state: 'failed', fault: 'This took too long and was stopped' });
});

it('leaves a large result out', async () => {
  const { tasks } = open();
  const task = tasks.start({ ...base, run: async () => 'x'.repeat(100_000) });
  expect((await tasks.wait(task.id)).result).toBeUndefined();
});

it('ends as stopped when the server restarts, and stays in the list', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'labstead-tasks-'));
  const path = join(folder, 'test.db');
  const first = open(path);
  const busy = first.tasks.start({ ...base, run: () => new Promise(() => {}) });
  const asked = first.tasks.start({ ...base, approval: true, run: async () => {} });
  first.db.close();
  const second = open(path);
  for (const { id } of [busy, asked])
    expect(second.tasks.get(id)).toMatchObject({ state: 'stopped', note: 'The server was restarted' });
  expect(second.tasks.list()).toHaveLength(2);
  second.db.close();
  rmSync(folder, { recursive: true });
});

it('only looks in read-only mode', async () => {
  const { config, tasks } = open();
  Object.assign(config, { readOnly: true });
  const run = async () => 'seen';
  expect(() => tasks.start({ ...base, run })).toThrow('Read-only mode is on');
  expect(() => tasks.start({ ...base, kind: 'change', run })).toThrow('Read-only mode is on');
  expect(await tasks.wait(tasks.start({ ...base, kind: 'scan', run }).id)).toMatchObject({ state: 'done' });
});
