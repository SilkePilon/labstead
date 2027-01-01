import { type Answers, fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';
import { reasonOf } from '../src/reasons.ts';
import { lengthOf } from '../src/threats.ts';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:8080', user: 'labstead', password: 'test' };
const recorded = await fixture(new URL('fixtures/v1.json', import.meta.url));
const open = (answers: Answers = {}) => openPlugin(folder, { answers: { ...recorded, ...answers }, fields });
const alert = (id: number, value: string, more: object = {}) => ({
  id,
  created_at: '2027-01-01T10:00:00Z',
  scenario: 'crowdsecurity/http-probing',
  events_count: 11,
  source: { cn: 'NL', as_name: 'Example Hosting', value },
  events: [{ meta: [{ key: 'target_fqdn', value: 'photos.home.example' }] }],
  decisions: [{ id, duration: '3h59m30s', origin: 'crowdsec', scope: 'Ip', value, scenario: 'x', simulated: false }],
  ...more,
});
const bouncer = (name: string, last_pull: string | null) => ({ name, last_pull, version: 'v0.0.34', revoked: false });
const openInside = (bouncers: object[], metrics = '') =>
  openPlugin(folder, {
    answers: recorded,
    fields,
    seen: {
      part: [
        { kind: 'part', id: 'p', name: 'crowdsec', image: 'crowdsecurity/crowdsec:v1.8', state: 'running', from: [] },
      ],
      machine: [],
    },
    run: () => ({
      code: 0,
      out: `version: v1.8.3-8a7a1774\n=====\n${JSON.stringify(bouncers)}\n=====\n${metrics}`,
      err: '',
    }),
  } as Parameters<typeof openPlugin>[1]);

test('shows an address once, also after several attacks', async () => {
  await using plugin = await open();
  await plugin.test();
  const { guard, threat } = await plugin.collect();
  expect(guard).toMatchObject([{ id: 'crowdsec', state: 'running', blocked: threat!.length }]);
  expect(threat!.find(({ id }) => id.startsWith('Ip:') && id !== 'Ip:')).toMatchObject({
    state: 'blocked',
    type: 'address',
    reason: 'SSH password guessing',
    attempts: 11,
  });
});

test('shows country, network and target, and leaves out tests', async () => {
  const simulated = [{ ...alert(3, '192.0.2.9').decisions[0], simulated: true }];
  const ended = [{ ...alert(4, '192.0.2.10').decisions[0], duration: '-5m0s' }];
  const list = [
    alert(2, '192.0.2.8'),
    alert(3, '192.0.2.9', { decisions: simulated }),
    alert(4, '192.0.2.10', { decisions: ended }),
  ];
  await using plugin = await open({ 'GET /v1/alerts': list });
  const { threat } = await plugin.collect('threats');
  expect(threat).toMatchObject([
    { name: '192.0.2.8', country: 'NL', network: 'Example Hosting', target: 'photos.home.example' },
  ]);
});

test('counts attacks once, without blocks by hand', async () => {
  const byHand = { decisions: [{ ...alert(3, 'x').decisions[0], origin: 'cscli' }] };
  await using plugin = await open({ 'GET /v1/alerts': [alert(2, '192.0.2.8'), alert(1, '192.0.2.7')] });
  expect((await plugin.collect('threats')).guard).toMatchObject([{ alerts: 2 }]);
  plugin.answer('GET /v1/alerts', [alert(4, '192.0.2.6'), alert(3, '192.0.2.5', byHand), alert(2, '192.0.2.8')]);
  expect((await plugin.collect('threats')).guard).toMatchObject([{ alerts: 3, blocked: 3 }]);
  expect((await plugin.collect('threats')).guard).toMatchObject([{ alerts: 3 }]);
  const past = (await plugin.call('history.read', { item: { id: 'crowdsec' }, field: 'alerts' })) as number[][];
  expect(past.map(([, value]) => value)).toEqual([1, 2, 3]);
});

test('works without any alert', async () => {
  await using plugin = await open({ 'GET /v1/alerts': null });
  expect(await plugin.collect()).toMatchObject({ guard: [{ blocked: 0, alerts: 0 }], threat: [] });
});

test('reads bouncers and the size of the block lists in the container', async () => {
  const metrics =
    'cs_active_decisions{action="ban",origin="CAPI",reason="http:scan"} 9000\ncs_active_decisions{action="ban",origin="lists:firehol",reason="x"} 200\ncs_active_decisions{action="ban",origin="crowdsec",reason="y"} 3\n';
  await using plugin = await openInside([bouncer('firewall', new Date().toISOString()), bouncer('old', null)], metrics);
  expect(await plugin.test()).toMatchObject({ version: '1.8.3' });
  expect((await plugin.collect()).guard).toMatchObject([
    {
      state: 'running',
      listed: 9200,
      parts: [
        { name: 'firewall', running: true },
        { name: 'old', running: false },
      ],
    },
  ]);
});

test.each([
  [[], 'No bouncer is connected'],
  [[bouncer('firewall', '2026-01-01T00:00:00Z')], 'No bouncer answers'],
])('says that blocks are not applied %#', async (bouncers, problem) => {
  await using plugin = await openInside(bouncers);
  expect((await plugin.collect()).guard).toMatchObject([{ state: 'degraded', problem }]);
});

test('blocks and unblocks', async () => {
  await using plugin = await open({ 'POST /v1/alerts': ['9'], 'DELETE /v1/decisions': { nbDeleted: '1' } });
  const { threat } = await plugin.collect('threats');
  await plugin.act('block', 'guard:crowdsec', { address: ' 203.0.113.7 ', time: 3_600_000 });
  await plugin.act('unblock', `threat:${threat![0]!.id}`);
  const [blocked, unblocked] = plugin.changes;
  expect(blocked!.body).toMatchObject([
    { source: { value: '203.0.113.7' }, decisions: [{ type: 'ban', duration: '60m', scope: 'Ip' }] },
  ]);
  expect(unblocked!.query).toEqual({ scopes: 'Ip', value: threat![0]!.name });
  await expect(plugin.act('block', 'guard:crowdsec', { address: 'everyone' })).rejects.toThrow('not an IP address');
});

test('says that the password is wrong', async () => {
  await using plugin = await open({ 'POST /v1/watchers/login': reply(401) });
  await expect(plugin.call('connect.session')).rejects.toMatchObject({ code: 'login' });
});

test('writes reasons in plain words', () => {
  expect(reasonOf('crowdsecurity/ssh-slow-bf_user-enum')).toBe('SSH password guessing');
  expect(reasonOf('LePresidente/authelia-bf')).toBe('Authelia password guessing');
  expect(reasonOf('crowdsecurity/CVE-2021-41773')).toBe('Attack with CVE-2021-41773');
  expect(reasonOf('crowdsecurity/iptables-scan-multi_ports')).toBe('Port scan');
  expect(reasonOf("manual 'too many scans'")).toBe('Too many scans');
  expect(reasonOf('someone/very-new_thing')).toBe('Very new thing');
});

test('reads lengths of time', () => {
  expect(lengthOf('1h30m0s')).toBe(5_400_000);
  expect(lengthOf('59m58.5s')).toBe(3_598_500);
  expect(lengthOf('250ms')).toBe(0);
  expect(lengthOf('-5m0s')).toBe(-300_000);
});
