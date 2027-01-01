import { openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';

const folder = new URL('..', import.meta.url);
const now = Date.now();
const iso = (time: number) => new Date(time).toISOString();
const post = (body: unknown, path = '/') => ({
  method: 'POST',
  path,
  query: {},
  headers: {},
  text: JSON.stringify(body),
});
const alert = (name: string, more: object = {}) => ({
  labels: { alertname: name, severity: 'warning', instance: 'nas:9100' },
  annotations: {},
  startsAt: iso(now - 60_000),
  ...more,
});
const grafana = (status: string) => ({
  receiver: 'Home',
  status,
  version: '1',
  title: '[FIRING:1] High temperature',
  alerts: [
    alert('High temperature', {
      status,
      fingerprint: 'aa11',
      annotations: { summary: 'nas is hot' },
      endsAt: status === 'resolved' ? iso(now) : '0001-01-01T00:00:00Z',
      panelURL: 'https://grafana.example.com/d/1?viewPanel=2',
    }),
  ],
});

it('shows alerts of Grafana until they are resolved', async () => {
  await using plugin = await openPlugin(folder);
  expect(await plugin.test()).toMatchObject({ name: 'Alerts' });
  await plugin.call('receiver.handle', post(grafana('firing')));
  expect((await plugin.collect()).issue).toMatchObject([
    { id: 'aa11', name: 'nas is hot', why: 'nas:9100', level: 'look', link: expect.stringContaining('viewPanel') },
  ]);
  await plugin.call('receiver.handle', post(grafana('resolved')));
  expect((await plugin.collect()).issue).toEqual([]);
});
it('takes alerts of Prometheus and VictoriaMetrics until their end', async () => {
  await using plugin = await openPlugin(folder);
  const list = [
    alert('KubePodCrashLooping', {
      endsAt: iso(now + 60_000),
      labels: { alertname: 'KubePodCrashLooping', severity: 'critical', pod: 'web-1' },
    }),
    alert('Watchdog', { endsAt: iso(now + 60_000) }),
    alert('OldOne', { endsAt: iso(now - 1000) }),
  ];
  expect(await plugin.call('receiver.handle', post(list, '/api/v2/alerts'))).toMatchObject({
    json: { status: 'success' },
  });
  expect((await plugin.collect()).issue).toMatchObject([
    { name: 'Kube pod crash looping', level: 'bad', why: 'web-1' },
  ]);
  expect(await plugin.call('receiver.handle', { ...post(1), text: 'nothing' })).toMatchObject({ status: 400 });
  expect(await plugin.call('receiver.handle', { ...post(1), method: 'GET' })).toMatchObject({ status: 405 });
});
it('reads Alertmanager and mutes', async () => {
  const active = alert('DiskFull', { fingerprint: 'f1', status: { state: 'active', silencedBy: [] } });
  const quiet = alert('Other', { fingerprint: 'f2', status: { state: 'suppressed', silencedBy: ['s1', 's2'] } });
  await using plugin = await openPlugin(folder, {
    fields: { address: 'http://192.0.2.10:9093' },
    answers: {
      'GET /api/v2/status': { versionInfo: { version: '0.35.1' }, cluster: { status: 'ready', name: 'c1' } },
      'GET /api/v2/alerts?inhibited=false': [active, quiet],
      'GET /api/v2/silences': [
        { id: 's1', endsAt: iso(now + 5000), comment: 'by hand' },
        { id: 's2', endsAt: iso(now + 9_000_000), comment: 'Muted in Labstead' },
      ],
      'POST /api/v2/silences': { silenceID: 's3' },
      'DELETE /api/v2/silence/s2': '',
    },
  });
  expect(await plugin.test()).toEqual({ name: 'Alertmanager', version: '0.35.1', same: 'c1' });
  const { issue } = await plugin.collect();
  expect(issue).toMatchObject([{ id: 'f1' }, { id: 'f2', mutedUntil: now + 9_000_000 }]);
  await plugin.act('mute', 'f1', { time: 3_600_000 });
  await plugin.act('unmute', 'f2');
  expect(plugin.changes).toMatchObject([
    { body: { matchers: [{ name: 'alertname', value: 'DiskFull', isEqual: true }, {}, {}] } },
    { method: 'DELETE', path: '/api/v2/silence/s2' },
  ]);
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
});
it('leaves alerts to the plugin of Grafana when it shows them', async () => {
  const from = [{ plugin: 'grafana', connection: 'g', id: 'aa11' }];
  const seen = { issue: [{ kind: 'issue', id: 'x', name: 'nas is hot', level: 'look', since: now, from }] };
  await using plugin = await openPlugin(folder, { seen });
  await plugin.call('receiver.handle', post(grafana('firing')));
  expect((await plugin.collect()).issue).toEqual([]);
});
