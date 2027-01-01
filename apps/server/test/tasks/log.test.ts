import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Me, TaskLines } from '@labstead/protocol';
import { describe, expect, it } from 'vitest';
import type { Core } from '../../src/core.ts';
import { createHider, levelOfLine, plainLines } from '../../src/tasks/clean.ts';
import { createTasks } from '../../src/tasks/index.ts';
import { type FakeCore, fakeCore } from '../fake-core.ts';
import { alex, person } from '../plugins/site.ts';

const open = (path = ':memory:', more: Partial<Core> = {}) => {
  const core = fakeCore(path, { audit: { add() {}, read: () => [] }, ...more });
  core.tasks = createTasks(core);
  core.put('app', [{ id: 'web', name: 'Web', state: 'running' }]);
  return core;
};
const { signal } = new AbortController();
const base = { what: 'Update Web', kind: 'update' as const, by: alex, on: { kind: 'app', id: 'web', name: 'Web' } };
const read = (core: FakeCore, id: string, after = 0, me: Me = alex, limit = 6000) =>
  core.handlers['tasks.log']!({ id, after, limit }, { me, site: 'home' }, signal) as TaskLines;
const printing = async (core: FakeCore, work: (id: string) => void, more: object = {}) => {
  const task = core.tasks.start({ ...base, ...more, run: async ({ id }) => work(id) });
  return core.tasks.wait(task.id);
};
const ESC = String.fromCharCode(27);

describe('a printed line', () => {
  it('has no colours and only the last state of a progress bar', () => {
    expect(plainLines(`${ESC}[1;32mDone${ESC}[0m\r\n`)).toEqual(['Done']);
    expect(plainLines('curl  10%\rcurl  60%\rcurl 100%\r\nnext')).toEqual(['curl 100%', 'next']);
    expect(plainLines(`a 1%${ESC}[2K${ESC}[1Ga 9%`)).toEqual(['a 9%']);
    expect(plainLines('12%\b\b\b99%')).toEqual(['99%']);
    expect(plainLines('\n \n')).toEqual([]);
  });
  it('has no secrets', () => {
    const hide = createHider();
    expect(hide('password=hunter2hunter2')).toBe('password=[hidden]');
    expect(hide('https://alex:hunter2@home.example/')).not.toContain('hunter2');
    const key = ['-----BEGIN PRIVATE KEY-----', 'MIIabc', 'DEF', '-----END PRIVATE KEY-----', 'after'];
    expect(key.map(hide)).toEqual(['[hidden]', undefined, undefined, undefined, 'after']);
  });
  it('is cut when it is very long', () => {
    expect(createHider()('x'.repeat(50_000))!.length).toBe(2001);
  });
  it('knows warnings and errors of package managers', () => {
    expect(levelOfLine('E: Unable to fetch some archives')).toBe('error');
    expect(levelOfLine('dpkg: error processing package web (--configure):')).toBe('error');
    expect(levelOfLine('W: Some index files failed to download')).toBe('warn');
    expect(levelOfLine('warning: /etc/pacman.conf installed as /etc/pacman.conf.pacnew')).toBe('warn');
    expect(levelOfLine('Setting up liberror-perl (0.17029-2) ...')).toBeUndefined();
  });
});

describe('the log of a task', () => {
  it('has the step of every line and can be read after a line', async () => {
    const core = open();
    const task = core.tasks.start({
      ...base,
      async run({ id, step }) {
        step('Downloading…');
        core.tasks.print(id, 'one\ntwo');
        step('Installing…');
        core.tasks.print(id, 'three');
      },
    });
    const ended = await core.tasks.wait(task.id);
    expect(ended.log).toEqual({ id: task.id, lines: 3, last: 'three' });
    const { lines, total } = read(core, task.id);
    expect(total).toBe(3);
    expect(lines.map(({ at, text, part }) => [at, text, part])).toEqual([
      [1, 'one', 'Downloading'],
      [2, 'two', undefined],
      [3, 'three', 'Installing'],
    ]);
    expect(read(core, task.id, 2).lines.map(({ text, part }) => [text, part])).toEqual([['three', 'Installing']]);
  });
  it('is not there without lines', async () => {
    const core = open();
    const task = await printing(core, () => {});
    expect(task.log).toBeUndefined();
    expect(() => read(core, task.id)).toThrow('does not exist');
  });
  it('ends with the reason of a failure, once', async () => {
    const core = open();
    const task = await printing(core, (id) => {
      core.tasks.print(id, 'E: The disk is full');
      throw new Error('The disk is full');
    });
    expect(read(core, task.id).lines.map(({ text, level }) => [text, level])).toEqual([
      ['E: The disk is full', 'error'],
    ]);
    const other = await printing(core, (id) => {
      core.tasks.print(id, 'Starting');
      throw new Error('Web does not stay running');
    });
    expect(read(core, other.id).lines.at(-1)).toMatchObject({ text: 'Web does not stay running', level: 'error' });
  });
  it('keeps the beginning and the end of a long one', async () => {
    const core = open();
    const task = await printing(core, (id) => {
      for (let i = 1; i <= 20_000; i++) core.tasks.print(id, `line ${i}`);
    });
    const { lines, total } = read(core, task.id);
    expect(total).toBe(20_000);
    expect(lines.length).toBeLessThanOrEqual(5250);
    expect(lines[0]!.text).toBe('line 1');
    expect(lines[999]!.at).toBe(1000);
    expect(lines[1000]!.at).toBeGreaterThan(15_000);
    expect(lines.at(-1)!.text).toBe('line 20000');
    const size = core.db.get<{ size: number }>('SELECT sum(length(data)) AS size FROM tasks_lines')!.size;
    expect(size).toBeLessThan(60_000);
  });
  it('tells about new lines a few times a second', async () => {
    const core = open();
    const before = core.puts.length;
    await printing(core, (id) => {
      for (let i = 0; i < 1000; i++) core.tasks.print(id, `line ${i}`);
    });
    expect(core.puts.length - before).toBeLessThan(5);
  });
});

it('is still there after a restart, and a resumed update adds to it', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'labstead-log-'));
  const path = join(folder, 'test.db');
  const log = { id: 'run-1', about: [base.on] };
  const first = open(path);
  const busy = first.tasks.start({
    ...base,
    log,
    async run({ id }) {
      for (let i = 1; i <= 300; i++) first.tasks.print(id, `before ${i}`);
      await new Promise(() => {});
    },
  });
  await Promise.resolve();
  expect(busy.state).toBe('busy');
  (first.tasks as ReturnType<typeof createTasks>).module.stop!(first);
  first.db.close();
  const second = open(path);
  expect(read(second, 'run-1').lines).toHaveLength(300);
  await printing(second, (id) => second.tasks.print(id, 'after'), { log });
  const { lines } = read(second, 'run-1');
  expect(lines.map(({ at }) => at)).toEqual(Array.from({ length: 301 }, (_, i) => i + 1));
  expect(lines.at(-1)!.text).toBe('after');
  second.db.close();
  rmSync(folder, { recursive: true });
});

it('is removed after a month, and a failed one after three', async () => {
  const core = open();
  const good = await printing(core, (id) => core.tasks.print(id, 'fine'));
  const bad = await printing(core, (id) => {
    core.tasks.print(id, 'hm');
    throw new Error('Broken');
  });
  const age = (days: number) => {
    core.db.run('UPDATE tasks_logs SET ended = ?', Date.now() - days * 86_400_000);
    const { module } = core.tasks as ReturnType<typeof createTasks>;
    module.start!(core);
    module.stop!(core);
    return [good, bad].map(({ id }) => core.tasks.log(id) !== undefined);
  };
  expect(age(29)).toEqual([true, true]);
  expect(age(31)).toEqual([false, true]);
  expect(age(91)).toEqual([false, false]);
  expect(core.db.all('SELECT * FROM tasks_lines')).toEqual([]);
});

describe('rights', () => {
  const sam = person('Sam', 'allow', { apps: ['web'] });
  const kim = person('Kim', 'allow', { apps: ['other'] });
  const access = (rule: string) =>
    ({
      ...fakeCore().access,
      rule: () => rule,
      sees: (me: Me, item: { id: string }) => me.apps === null || me.apps.includes(item.id),
    }) as unknown as Core['access'];

  it('hides it from people who may not see the app', async () => {
    const core = open(':memory:', { access: access('allow') });
    const { id } = await printing(core, (task) => core.tasks.print(task, 'secret thing'));
    expect(read(core, id, 0, sam).lines).toHaveLength(1);
    expect(() => read(core, id, 0, kim)).toThrow('does not exist');
    core.put('app', [], ['web']);
    expect(() => read(core, id, 0, kim)).toThrow('does not exist');
  });
  it('needs every app of an update of several', async () => {
    const core = open(':memory:', { access: access('allow') });
    const about = [base.on, { kind: 'app', id: 'other', name: 'Other' }];
    await printing(core, (task) => core.tasks.print(task, 'both'), { log: { id: 'run', about } });
    expect(() => read(core, 'run', 0, sam)).toThrow('does not exist');
    expect(read(core, 'run').lines).toHaveLength(1);
  });
  it('needs the permission for logs', async () => {
    const core = open(':memory:', { access: access('block') });
    const { id } = await printing(core, (task) => core.tasks.print(task, 'line'));
    expect(() => read(core, id)).toThrow('does not exist');
  });
});
