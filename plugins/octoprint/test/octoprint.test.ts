import { openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { printerItem } from '../src/print.ts';

const folder = new URL('..', import.meta.url);
const job = (state: string, completion: number | null = null, more: object = {}) => ({
  state,
  error: null,
  job: {
    file: { name: completion === null ? null : 'hook.gcode', display: completion === null ? null : 'Hook.gcode' },
  },
  progress: { completion, printTimeLeft: completion === null ? null : 900 },
  ...more,
});
const open = (answers: Record<string, unknown> = {}) =>
  openPlugin(folder, {
    answers: {
      'GET /api/version': { api: '0.1', server: '2.0.3', text: 'OctoPrint 2.0.3' },
      'GET /api/job': job('Printing', 42),
      'GET /api/settings': { appearance: { name: 'Workshop' } },
      'POST /api/job': reply(204),
      ...answers,
    },
    fields: { address: 'http://192.0.2.10', key: 'made-up' },
  });
const itemFor = (...args: Parameters<typeof job>) => printerItem(job(...args), 'Printer', '');

it('tells the version', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'OctoPrint', version: '2.0.3' });
});

it('explains a wrong key', async () => {
  await using plugin = await open({ 'GET /api/version': reply(403) });
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
});

it('shows the print', async () => {
  await using plugin = await open();
  const { printer } = await plugin.collect();
  expect(printer).toMatchObject([
    {
      name: 'Workshop',
      type: 'threeD',
      state: 'running',
      job: 'Hook.gcode',
      progress: 42,
      timeLeft: 900_000,
      cannot: ['resume'],
    },
  ]);
});

it('works with a key that may not read settings', async () => {
  await using plugin = await open({ 'GET /api/settings': reply(403) });
  const { printer } = await plugin.collect();
  expect(printer).toMatchObject([{ name: 'OctoPrint' }]);
});

it('knows every state', () => {
  expect(itemFor('Operational')).toMatchObject({ state: 'scheduled', cannot: ['pause', 'resume', 'cancel'] });
  expect(itemFor('Operational')).toMatchObject({ job: undefined, progress: undefined });
  expect(itemFor('Operational', 100)).toMatchObject({ state: 'succeeded', job: 'Hook.gcode' });
  expect(itemFor('Paused', 10)).toMatchObject({ state: 'failed', problem: 'The print is paused', cannot: ['pause'] });
  expect(itemFor('Offline')).toMatchObject({ state: 'offline' });
  expect(itemFor('Offline after error', null, { error: 'MINTEMP triggered' })).toMatchObject({
    state: 'failed',
    problem: 'MINTEMP triggered',
  });
});

it('pauses, resumes and cancels', async () => {
  await using plugin = await open();
  await plugin.collect();
  for (const action of ['pause', 'resume', 'cancel']) await plugin.act(action, 'printer');
  expect(plugin.changes.map(({ body }) => body)).toEqual([
    { command: 'pause', action: 'pause' },
    { command: 'pause', action: 'resume' },
    { command: 'cancel' },
  ]);
}, 10_000);

it('says that nothing is printing', async () => {
  await using plugin = await open({ 'POST /api/job': reply(409, 'Printer is neither printing nor paused') });
  await plugin.collect();
  await expect(plugin.act('cancel', 'printer')).rejects.toThrow('The printer is not printing');
});
