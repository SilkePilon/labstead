import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { reasonOf } from '../src/collect.ts';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:3000/grafana', token: 'test' };
const answers = await fixture(new URL('fixtures/v13.json', import.meta.url));
const open = (more = {}) => openPlugin(folder, { answers: { ...answers, ...more }, fields });
const ALERTS = 'GET /api/alertmanager/grafana/api/v2/alerts?inhibited=false';
const alert = (more: object = {}) => ({
  fingerprint: 'f1',
  labels: { alertname: 'Hot', severity: 'critical', instance: 'nas' },
  annotations: {},
  startsAt: new Date(Date.now() - 60_000).toISOString(),
  endsAt: new Date(Date.now() + 60_000).toISOString(),
  status: { state: 'active', silencedBy: [] },
  ...more,
});

it('shows the version, data sources and dashboards', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '13.4.1', cannot: ['mute', 'unmute'] });
  const { app, check, stat, dashboard } = await plugin.collect('state', 'sources', 'dashboards');
  expect(app).toMatchObject([{ state: 'running', version: '13.4.1', addresses: ['192.0.2.10:3000'] }]);
  expect(check).toMatchObject([
    { name: 'Prometheus in Grafana', state: 'down', up: 0, problem: 'Grafana cannot reach it' },
    { name: 'TestData in Grafana', state: 'running', up: 100 },
  ]);
  expect(Object.fromEntries(stat!.map(({ id, value }) => [id, value]))).toEqual({
    dashboards: 3,
    sources: 2,
    failing: 1,
  });
  expect(dashboard![0]).toMatchObject({
    name: 'Power use',
    starred: true,
    folder: 'Home',
    link: 'http://192.0.2.10:3000/grafana/d/power-use',
  });
});

it('leads from an alert to its panel or its rule', async () => {
  await using plugin = await open({
    [ALERTS]: [
      alert({ generatorURL: 'http://localhost:3000/alerting/grafana/abc/view' }),
      alert({ fingerprint: 'f2', annotations: { __dashboardUid__: 'power', __panelId__: '4' } }),
      alert({ fingerprint: 'f3', endsAt: new Date(Date.now() - 1000).toISOString() }),
    ],
  });
  const { issue } = await plugin.collect('alerts');
  expect(issue).toMatchObject([
    { id: 'f1', level: 'bad', link: 'http://192.0.2.10:3000/grafana/alerting/grafana/abc/view' },
    { id: 'f2', link: 'http://192.0.2.10:3000/grafana/d/power?viewPanel=4' },
  ]);
});

it('mutes, unmutes and stars', async () => {
  const muted = { id: 's1', endsAt: new Date(Date.now() + 9e6).toISOString(), comment: 'Muted in Labstead' };
  await using plugin = await open({
    'GET /api/access-control/user/actions': { 'alert.instances:create': true },
    [ALERTS]: [alert({ status: { state: 'suppressed', silencedBy: ['s1'] } })],
    'GET /api/alertmanager/grafana/api/v2/silences': [muted],
    'POST /api/alertmanager/grafana/api/v2/silences': { silenceID: 's2' },
    'DELETE /api/alertmanager/grafana/api/v2/silence/s1': {},
    'POST /api/user/stars/dashboard/uid/network': {},
    'DELETE /api/user/stars/dashboard/uid/power-use': {},
  });
  expect(await plugin.test()).toMatchObject({ cannot: [] });
  const { issue } = await plugin.collect('alerts', 'dashboards');
  expect(issue).toMatchObject([{ id: 'f1', mutedUntil: Date.parse(muted.endsAt) }]);
  await plugin.act('mute', 'f1', { time: 3_600_000 });
  await plugin.act('unmute', 'f1');
  await plugin.act('star', 'network');
  await plugin.act('unstar', 'power-use');
  expect(plugin.changes.map(({ method, path }) => `${method} ${path}`)).toEqual([
    'POST /api/alertmanager/grafana/api/v2/silences',
    'DELETE /api/alertmanager/grafana/api/v2/silence/s1',
    'POST /api/user/stars/dashboard/uid/network',
    'DELETE /api/user/stars/dashboard/uid/power-use',
  ]);
  expect(plugin.changes[0]!.body).toMatchObject({ matchers: [{ name: 'alertname', value: 'Hot' }, {}, {}] });
});

it('leaves out data sources that cannot be checked', async () => {
  await using plugin = await open({
    'GET /api/datasources': [
      { uid: 'a', name: 'A', type: 'x' },
      { uid: 'b', name: 'B', type: 'y' },
    ],
    'GET /api/datasources/uid/a/health': reply(404, { message: 'Plugin unavailable' }),
    'GET /api/datasources/uid/b/health': reply(400, 'not json'),
  });
  const { check, stat } = await plugin.collect('sources');
  expect(check ?? []).toEqual([]);
  expect(stat).toMatchObject([{ value: 2 }, { value: 0 }]);
});

it('works when nothing is there yet', async () => {
  await using plugin = await open({
    [ALERTS]: [],
    'GET /api/datasources': [],
    'GET /api/search?type=dash-db&limit=5000': [],
  });
  const { issue, check, dashboard } = await plugin.collect();
  expect([issue ?? [], check ?? [], dashboard ?? []]).toEqual([[], [], []]);
});

it('says what is wrong', async () => {
  await using locked = await open({ 'GET /api/access-control/user/actions': reply(401) });
  await expect(locked.test()).rejects.toMatchObject({ code: 'login' });
  await using old = await open({ 'GET /api/access-control/user/actions': reply(404) });
  expect(await old.test()).toMatchObject({ cannot: [] });
  await using other = await open({ 'GET /api/health': '<html></html>' });
  await expect(other.test()).rejects.toThrow('There is no Grafana at this address');
  await using ill = await open({ 'GET /api/health': reply(503, { database: 'failing' }) });
  expect((await ill.collect('state')).app).toMatchObject([{ state: 'down' }]);
  await using odd = await open({ [ALERTS]: { message: 'no' } });
  await expect(odd.collect('alerts')).rejects.toThrow('There is no Grafana at this address');
  expect(reasonOf(undefined)).toBe('Grafana reports an error');
  expect(reasonOf('unknown  database')).toBe('unknown database');
});
