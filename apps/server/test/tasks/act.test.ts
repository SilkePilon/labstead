import type { Me } from '@labstead/protocol';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createService, type Service } from '../plugins/service.ts';
import { alex, auditOf, openSite, person, removeSite, type Site } from '../plugins/site.ts';

let site: Site;
let service: Service;
beforeAll(async () => {
  [site, service] = await Promise.all([openSite(), createService()]);
  await site.call('connections.save', { plugin: 'house', fields: { address: service.address, key: 'right' } });
  await site.until(() => site.ids('part').length === 1);
});
afterAll(async () => {
  await site.stop();
  await service.close();
  removeSite(site);
});
beforeEach(() => {
  service.asked.length = 0;
});
const act = (action: string, input: Record<string, unknown> = {}, me: Me = alex, id = 'web') =>
  site.call('actions.run', { action, kind: 'app', id, input }, me);
const end = (id: string) => site.core.tasks.wait(id);
const last = () => auditOf(site).at(-1) as unknown as Record<string, unknown>;

describe('input', () => {
  it('is checked before anything happens', async () => {
    await expect(act('resize')).rejects.toMatchObject({ status: 422, message: 'Memory is missing' });
    await expect(act('resize', { memory: 'a lot' })).rejects.toMatchObject({
      fields: { memory: 'Memory needs a number' },
    });
    await expect(act('resize', { memory: 10 })).rejects.toThrow('at least 1000');
    expect(service.asked.filter(({ method }) => method === 'POST')).toEqual([]);
  });

  it('reaches the plugin clean, and secrets stay out of the task and the log', async () => {
    const task = await act('resize', { memory: '2000', token: 'hush', extra: 1 });
    expect(task.input).toEqual({ memory: 2000, token: '••••••' });
    expect(await end(task.id)).toMatchObject({ state: 'done' });
    const sent = service.asked.find(({ path }) => path === '/apps/web/resize')!;
    expect(JSON.parse(sent.body)).toEqual({ memory: 2000, token: 'hush' });
    expect(JSON.stringify([auditOf(site), site.core.db.all('SELECT * FROM tasks_list')])).not.toContain('hush');
  });
});

describe('what is possible', () => {
  it('looks at the state of the item', async () => {
    await expect(act('resize', { memory: 2000 }, alex, 'db')).rejects.toThrow(
      'This is not possible while Db is stopped',
    );
  });
  it('knows who offers what', async () => {
    await expect(act('fly')).rejects.toThrow('Web does not offer this');
    await expect(act('restart', {}, alex, 'nothing')).rejects.toThrow('no longer exists');
    await expect(site.call('actions.run', { action: 'house.fly', input: {} })).rejects.toThrow(
      'nothing that can do this',
    );
  });
});

describe('permission', () => {
  const assistant = person('Chat', 'allow', { kind: 'assistant', id: 'chat' });

  it('is the stricter one of the person and the plugin', async () => {
    await expect(act('restart', {}, person('Sam', 'block'))).rejects.toMatchObject({ status: 403 });
    expect(last()).toMatchObject({ result: 'blocked', who: { name: 'Sam' } });
    await site.call('plugins.rights', { id: 'house', rights: { restart: 'block' } });
    await expect(act('restart')).rejects.toThrow('"Restart" is blocked for House');
    await site.call('plugins.rights', { id: 'house', rights: { restart: 'ask' } });
    expect((await act('restart')).state).toBe('busy');
    const asked = await act('restart', {}, assistant, 'db');
    expect(asked.state).toBe('approval');
    await site.call('tasks.approve', { id: asked.id, yes: false });
    await site.call('plugins.rights', { id: 'house', rights: { restart: 'allow' } });
    expect((await end(asked.id)).state).toBe('declined');
  });

  it('lets an agent do what its access allows, unless the owner chose to be asked', async () => {
    const agent = person('Codex', 'allow', { kind: 'agent', id: 'codex' });
    const resize = (me: Me) => act('resize', { memory: 3000 }, me);
    const free = await resize(agent);
    expect(free.state).toBe('busy');
    expect((await end(free.id)).state).toBe('done');
    const waits = await resize(assistant);
    expect(waits.state).toBe('approval');
    await site.call('tasks.approve', { id: waits.id, yes: false });
    await expect(resize(person('Codex', 'block', { kind: 'agent', id: 'codex' }))).rejects.toMatchObject({
      status: 403,
    });
    await site.call('plugins.rights', { id: 'house', rights: { resize: 'ask' } });
    const asked = await resize(agent);
    expect(asked.state).toBe('approval');
    await site.call('tasks.approve', { id: asked.id, yes: false });
    await site.call('plugins.rights', { id: 'house', rights: { resize: 'block' } });
    await expect(resize(agent)).rejects.toMatchObject({ code: 'blocked' });
    await site.call('plugins.rights', { id: 'house', rights: { resize: 'allow' } });
  });

  it('waits for someone who may approve', async () => {
    const sam = person('Sam', 'ask');
    const task = await act('restart', {}, sam, 'db');
    expect(task.state).toBe('approval');
    expect(last()).toMatchObject({ result: 'waiting' });
    expect(service.count('/apps/db/restart')).toBe(0);
    await expect(site.call('tasks.approve', { id: task.id, yes: true }, sam)).rejects.toMatchObject({ status: 403 });
    await expect(site.call('tasks.approve', { id: task.id, yes: true }, assistant)).rejects.toMatchObject({
      status: 403,
    });
    await site.call('tasks.approve', { id: task.id, yes: true });
    expect(await end(task.id)).toMatchObject({ state: 'done', by: { name: 'Sam' }, note: 'Approved by Alex' });
    expect(service.count('/apps/db/restart')).toBe(1);
    expect(last()).toMatchObject({ what: 'Restart', who: { name: 'Sam' }, result: 'done', note: 'Approved by Alex' });
    await expect(site.call('tasks.approve', { id: task.id, yes: true })).rejects.toMatchObject({ status: 409 });
  });

  it('can be declined', async () => {
    const task = await act('restart', {}, person('Sam', 'ask'), 'db');
    await site.call('tasks.approve', { id: task.id, yes: false });
    expect(await end(task.id)).toMatchObject({ state: 'declined', note: 'Declined by Alex' });
    expect(service.count('/apps/db/restart')).toBe(0);
  });

  it('hides apps and tasks outside the scope of a person', async () => {
    const kim = person('Kim', 'allow', { apps: ['db'] });
    await expect(act('restart', {}, kim)).rejects.toMatchObject({ status: 404 });
    const task = await act('slow');
    await expect(site.call('tasks.stop', { id: task.id }, kim)).rejects.toMatchObject({ status: 404 });
    await site.call('tasks.stop', { id: task.id });
    expect((await end(task.id)).state).toBe('stopped');
  });

  it('respects what a connection cannot do', async () => {
    service.house.cannot = ['restart'];
    const fields = { address: service.address, key: 'right' };
    await site.call('connections.save', { id: 'house', plugin: 'house', fields });
    await site.until(() => site.connection('house')?.state === 'connected' && site.connection('house')?.cannot);
    await expect(act('restart')).rejects.toMatchObject({ code: 'cannot' });
    expect(site.one('app', 'web')?.cannot).toEqual(['restart']);
    service.house.cannot = undefined;
    await site.call('connections.save', { id: 'house', plugin: 'house', fields });
    await site.until(() => site.connection('house')?.state === 'connected');
  });
});

describe('running', () => {
  it('does the same thing only once at a time', async () => {
    const [first, second] = [await act('slow'), await act('slow')];
    expect(second.id).toBe(first.id);
    await site.call('tasks.stop', { id: first.id });
    expect(await end(first.id)).toMatchObject({ state: 'stopped' });
  });

  it('tells why it failed', async () => {
    service.house.answers.set('/apps/web/restart', { status: 500 });
    const ended = await end((await act('restart')).id);
    service.house.answers.delete('/apps/web/restart');
    expect(ended).toMatchObject({ state: 'failed' });
    expect(ended.fault).toBeTruthy();
    expect(ended.steps.at(-1)?.state).toBe('failed');
  });
});

describe('questions', () => {
  const ask = (about: string, me = alex, id = 'web') =>
    site.call('questions.ask', { question: 'notes', kind: 'app', id, input: { about } }, me);

  it('are answered once for everyone who asks the same', async () => {
    service.house.answers.set('/apps/web/notes', { text: 'hello', private: 'x' });
    expect(await Promise.all([ask('a'), ask('a')])).toEqual([{ text: 'hello' }, { text: 'hello' }]);
    await ask('a');
    expect(service.count('/apps/web/notes')).toBe(1);
    await ask('b');
    expect(service.count('/apps/web/notes')).toBe(2);
  });
  it('do not keep a failure, and check who asks', async () => {
    service.house.answers.set('/apps/db/notes', { status: 500 });
    await expect(ask('a', alex, 'db')).rejects.toThrow();
    service.house.answers.set('/apps/db/notes', { text: 'fine' });
    expect(await ask('a', alex, 'db')).toEqual({ text: 'fine' });
    await expect(ask('a', person('Kim', 'allow', { apps: ['db'] }))).rejects.toMatchObject({ status: 404 });
  });
});
