import { openPlugin } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { applyCall, graceOf, type Job, lengthOf, readCall, stateOf } from '../src/calls.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const call = (path: string, query = {}, text = '', method = 'GET') => ({ method, path, query, headers: {}, text });
const open = () => openPlugin(new URL('..', import.meta.url), { fields: { job: 'Photo import', every: '1h' } });

it('follows the calls of a job', async () => {
  await using plugin = await open();
  const read = async () => (await plugin.collect()).check![0];
  expect(await plugin.test()).toEqual({ name: 'Photo import' });
  expect(await read()).toMatchObject({ name: 'Photo import', state: 'starting', up: 100 });
  expect(await plugin.call('receiver.handle', call('/'))).toEqual({ json: { ok: true } });
  expect(await read()).toMatchObject({ state: 'running' });
  await plugin.call('receiver.handle', call('/2', {}, 'Disk is full\n', 'POST'));
  expect(await read()).toMatchObject({ state: 'down', up: 0, problem: 'Disk is full' });
  await plugin.call('receiver.handle', call('/0'));
  expect(await read()).toMatchObject({ state: 'running' });
  expect(await plugin.call('receiver.handle', call('/other'))).toMatchObject({ status: 404 });
  expect(await plugin.call('receiver.handle', call('/', {}, '', 'DELETE'))).toMatchObject({ status: 405 });
});
it('can be paused', async () => {
  await using plugin = await open();
  const id = (await plugin.collect()).check![0].id;
  await plugin.act('pause', id);
  expect((await plugin.collect()).check![0]).toMatchObject({ state: 'stopped' });
  await plugin.act('resume', id);
  expect((await plugin.collect()).check![0]).toMatchObject({ state: 'running' });
});
it('reads the calls of Uptime Kuma and healthchecks', () => {
  expect(readCall('/', { status: 'up', msg: 'OK', ping: '120' })).toEqual({ what: 'done', took: 120 });
  expect(readCall('/', { status: 'down', msg: 'No space' })).toEqual({ what: 'failed', why: 'No space' });
  expect(readCall('/fail', {})).toEqual({ what: 'failed', why: 'The job failed' });
  expect(readCall('/3', {})).toEqual({ what: 'failed', why: 'Exit code 3' });
  expect(readCall('/start/', {})).toEqual({ what: 'start' });
});
it('notices a job that is late, also one that never called', () => {
  const start: Job = { since: 0, created: 0 };
  const every = lengthOf('1h');
  expect(graceOf(every)).toBe(6 * MINUTE);
  expect(graceOf(lengthOf('30d'))).toBe(HOUR);
  expect(stateOf(start, every, every).state).toBe('starting');
  expect(stateOf(start, every, 3 * HOUR)).toMatchObject({ state: 'down', problem: 'No call for 3 hours' });
  const began = applyCall(start, { what: 'start' }, HOUR);
  const done = applyCall(began, { what: 'done' }, HOUR + 90_000);
  expect(stateOf(done, every, 2 * HOUR)).toMatchObject({ state: 'running', responseTime: 90_000 });
  expect(stateOf(done, every, 4 * HOUR)).toMatchObject({ state: 'down', since: 2 * HOUR + 90_000 + 6 * MINUTE });
});
