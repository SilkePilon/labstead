import { openPlugin, reply, talk } from '@labstead/kit/test';
import { expect, it } from 'vitest';

const folder = new URL('..', import.meta.url);
const config = {
  cameras: {
    front_door: { enabled: true, friendly_name: 'Front door', record: { enabled: true, enabled_in_config: true } },
    back_garden: { record: { enabled: false, enabled_in_config: false } },
    attic: { enabled: false },
  },
};
const stats = {
  cameras: { front_door: { camera_fps: 5.1 }, back_garden: { camera_fps: 0 } },
  detectors: { coral: { inference_speed: 8.2 }, cpu: { inference_speed: 12 } },
  service: {
    version: '0.18.4-e078001',
    storage: { '/media/frigate/recordings': { total: 1000, used: 250 } },
  },
};
const now = Date.now() / 1000;
const detection = (id: string, camera: string, label: string, start_time: number) => ({
  id,
  camera,
  label,
  start_time,
});
const usual = {
  'GET /api/stats': stats,
  'GET /api/config': config,
  'GET /api/profile': { username: 'anonymous', role: 'admin' },
  'POST /api/login': '',
  'GET /ws': talk(() => []),
};

const open = (answers: Record<string, unknown> = {}, fields: Record<string, string> = {}) =>
  openPlugin(folder, {
    answers: { ...usual, ...answers },
    fields: { address: 'http://192.0.2.10:5000', ...fields },
  });
const eventsFor = (query: Record<string, string | number>) =>
  `GET /api/events?${new URLSearchParams(
    Object.entries({ include_thumbnails: 0, ...query })
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => [key, String(value)]),
  )}`;
const today = new Date().setHours(0, 0, 0, 0) / 1000;
const recent = Math.max(today, now - 5);

it('works without a login on the inner port', async () => {
  await using plugin = await open();
  await plugin.call('connect.session');
  expect(await plugin.test()).toEqual({ name: 'Frigate', version: '0.18.4' });
  expect(plugin.sent.some(({ path }) => path === '/api/login')).toBe(false);
});

it('signs in and knows that a viewer may not record', async () => {
  await using plugin = await open(
    { 'GET /api/profile': { username: 'alex', role: 'viewer' } },
    { user: 'alex', password: 'made-up' },
  );
  await plugin.call('connect.session');
  expect(await plugin.test()).toMatchObject({ cannot: ['record', 'stopRecord'] });
  expect(plugin.sent[0]).toMatchObject({ method: 'POST', path: '/api/login' });
});

it('explains a wrong password', async () => {
  await using plugin = await open(
    { 'POST /api/login': reply(401, { message: 'Login failed' }) },
    { user: 'alex', password: 'wrong' },
  );
  await expect(plugin.call('connect.session')).rejects.toMatchObject({ code: 'login' });
});

it('works when the login is switched off', async () => {
  await using plugin = await open(
    { 'POST /api/login': reply(404, { message: 'Authentication is disabled' }) },
    { user: 'alex', password: 'made-up' },
  );
  expect(await plugin.call('connect.session')).toMatchObject({ ttl: '12h' });
});

it('shows cameras with the detections of today', async () => {
  await using plugin = await open({
    [eventsFor({ after: today, limit: 500 })]: [
      detection('3', 'front_door', 'person', recent),
      detection('2', 'front_door', 'person', recent - 0.2),
      detection('1', 'front_door', 'car', recent - 0.3),
    ],
    [eventsFor({ camera: 'back_garden', limit: 1 })]: [detection('0', 'back_garden', 'cat', 1_790_000_000)],
    [eventsFor({ after: recent, limit: 500 })]: [detection('4', 'front_door', 'delivery_van', recent + 1)],
  });
  const first = await plugin.collect('cameras');
  expect(first.camera).toMatchObject([
    {
      id: 'front_door',
      name: 'Front door',
      state: 'online',
      recording: true,
      detections: 3,
      byType: [
        { type: 'Person', count: 2 },
        { type: 'Car', count: 1 },
      ],
      cannot: ['record'],
    },
    {
      id: 'back_garden',
      name: 'Back garden',
      state: 'offline',
      recording: false,
      detections: 0,
      detectedAt: 1_790_000_000_000,
      cannot: ['stopRecord', 'record'],
    },
  ]);
  const second = await plugin.collect('cameras');
  expect(second.camera![0]).toMatchObject({ detections: 4 });
  expect(second.camera![0]!.byType).toContainEqual({ type: 'Delivery van', count: 1 });
});

it('shows how fast the detector is and how full the disk', async () => {
  await using plugin = await open();
  const { stat } = await plugin.collect('stats');
  expect(stat).toMatchObject([
    { id: 'detector', value: 10.1, unit: 'ms' },
    { id: 'storage', value: 25, unit: '%' },
    { id: 'free', value: 0.8, unit: 'GB' },
  ]);
});

it('shows nothing it does not know', async () => {
  await using plugin = await open({
    'GET /api/config': { cameras: {} },
    'GET /api/stats': { service: { version: '0.14.0', storage: { '/media/frigate/recordings': {} } } },
    [eventsFor({ after: today, limit: 500 })]: [],
  });
  expect(await plugin.collect()).toEqual({ camera: [], stat: [] });
});

it('switches the recording and waits until it is done', async () => {
  const asked: unknown[] = [];
  await using plugin = await open({
    [eventsFor({ after: today, limit: 500 })]: [],
    [eventsFor({ camera: 'front_door', limit: 1 })]: [],
    [eventsFor({ camera: 'back_garden', limit: 1 })]: [],
    'GET /ws': talk((text) => {
      asked.push(JSON.parse(text));
      return [JSON.stringify({ topic: 'front_door/recordings/state', payload: 'OFF' })];
    }),
  });
  await plugin.collect('cameras');
  await plugin.act('stopRecord', 'front_door');
  expect(asked).toEqual([{ topic: 'front_door/recordings/set', payload: 'OFF' }]);
});
