import { openPlugin, reply, talk } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { isTrouble } from '../src/comms.ts';

const folder = new URL('..', import.meta.url);
const flows = [
  { id: 'f1', type: 'tab', label: 'Heating', info: '# Warm in the morning\nmore' },
  { id: 'f2', type: 'tab', label: 'Garden', disabled: true },
  { id: 'f3', type: 'tab', label: '' },
  { id: 'n1', type: 'mqtt in', z: 'f1', name: 'Thermostat' },
  { id: 'n2', type: 'debug', z: 'f1' },
  { id: 'n3', type: 'switch', z: 'f3', name: 'Lamp' },
];
const usual = {
  'GET /flows': flows,
  'GET /settings': { version: '5.0.12' },
  'GET /auth/login': { type: 'credentials' },
  'POST /auth/token': { access_token: 'made-up-access', expires_in: 604_800 },
};
function open(messages: object[] = [], answers: Record<string, unknown> = {}, fields: Record<string, string> = {}) {
  const asked: object[] = [];
  const server = talk((text) => {
    const message = JSON.parse(text) as { auth?: string; subscribe?: string };
    asked.push(message);
    if (message.auth) return [JSON.stringify({ auth: 'ok' })];
    return message.subscribe === 'status/#' ? [JSON.stringify(messages)] : [];
  });
  return openPlugin(folder, {
    answers: { ...usual, 'GET /comms': server, ...answers },
    fields: { address: 'http://192.0.2.10:1880', ...fields },
  }).then((plugin) => Object.assign(plugin, { asked }));
}
const login = { user: 'alex', password: 'made-up' };
const status = (id: string, text: string, fill: string) => ({ topic: `status/${id}`, data: { text, fill } });

it('tells the version', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'Node-RED', version: '5.0.12' });
});

it('knows that a reader may not change flows', async () => {
  await using plugin = await open([], {
    'GET /settings': { version: '5.0.12', user: { username: 'reader', permissions: 'read' } },
  });
  expect(await plugin.test()).toMatchObject({ cannot: ['enable', 'disable'] });
});

it('signs in once for requests and nodes', async () => {
  await using plugin = await open([], {}, login);
  expect(await plugin.call('connect.session')).toEqual({
    headers: { Authorization: 'Bearer made-up-access' },
    ttl: '167h',
  });
  await plugin.collect();
  expect(plugin.asked[0]).toEqual({ auth: 'made-up-access' });
});

it('explains a wrong password', async () => {
  await using plugin = await open([], { 'POST /auth/token': reply(403, { error: 'invalid_grant' }) }, login);
  await expect(plugin.call('connect.session')).rejects.toMatchObject({ code: 'login' });
});

it('needs no login when there is none', async () => {
  await using plugin = await open([], { 'GET /auth/login': {} }, login);
  expect(await plugin.call('connect.session')).toEqual({});
});

it('shows flows and the node with a problem', async () => {
  await using plugin = await open([
    status('n1', 'node-red:common.status.disconnected', 'red'),
    status('n3', 'off', 'red'),
  ]);
  const { workflow, issue } = await plugin.collect();
  expect(workflow).toMatchObject([
    { id: 'f1', name: 'Heating', state: 'failed', problem: 'Thermostat: disconnected', about: 'Warm in the morning' },
    { id: 'f2', enabled: false, state: 'scheduled', cannot: ['run', 'stop', 'disable'] },
    { id: 'f3', name: 'Flow', state: 'scheduled', cannot: ['run', 'stop', 'enable'] },
  ]);
  expect(issue).toEqual([]);
});

it('says why all flows are stopped', async () => {
  await using plugin = await open([
    { topic: 'notification/runtime-state', data: { error: 'missing-types', types: ['hue-light', 'hue-light'] } },
  ]);
  const { issue } = await plugin.collect();
  expect(issue).toMatchObject([
    { name: 'Flows are stopped', level: 'bad', why: 'These nodes are not installed: hue-light' },
  ]);
});

it('takes a node that keeps connecting for broken', () => {
  const text = 'node-red:common.status.connecting';
  expect(isTrouble({ text, fill: 'yellow', at: Date.now() - 60_000 })).toBe(true);
  expect(isTrouble({ text, fill: 'yellow', at: Date.now() })).toBe(false);
  expect(isTrouble({ text: 'connected', fill: 'green', at: 0 })).toBe(false);
});

it('turns a flow on and off and keeps its nodes', async () => {
  const flow = { id: 'f1', label: 'Heating', nodes: [{ id: 'n1' }], configs: [] };
  await using plugin = await open([], { 'GET /flow/f1': flow, 'PUT /flow/f1': { id: 'f1' } });
  await plugin.collect();
  await plugin.act('disable', 'f1');
  await plugin.act('enable', 'f1');
  expect(plugin.changes.map(({ body }) => body)).toEqual([
    { ...flow, disabled: true },
    { ...flow, disabled: false },
  ]);
});

it('works without flows', async () => {
  await using plugin = await open([], { 'GET /flows': [] });
  expect(await plugin.collect()).toEqual({ workflow: [], issue: [] });
});
