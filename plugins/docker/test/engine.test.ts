import { describe, expect, test } from 'vitest';
import { readPort } from '../src/act/ports.ts';
import { type Happened, readMessage, toEvents } from '../src/collect/events.ts';
import { readCpu, readMemory } from '../src/collect/stats.ts';
import { frameLines, readFrames } from '../src/engine/frames.ts';
import { readTar, writeTar } from '../src/engine/tar.ts';
import { readFacts } from '../src/host/facts-text.ts';
import { Layers } from '../src/host/images.ts';
import { readListening } from '../src/install/around.ts';
import { toLine } from '../src/talk/logs.ts';

const bytes = (text: string) => new TextEncoder().encode(text);
const frame = (side: number, text: string) => {
  const data = bytes(text);
  return new Uint8Array([side, 0, 0, 0, 0, 0, data.length >> 8, data.length & 255, ...data]);
};

test('frames survive every cut', async () => {
  const whole = [...frame(1, 'first li'), ...frame(2, 'oops\n'), ...frame(1, 'né\nlast')];
  for (const size of [1, 3, 7, 1000]) {
    const chunks = (async function* () {
      for (let at = 0; at < whole.length; at += size) yield new Uint8Array(whole.slice(at, at + size));
    })();
    const lines = [];
    for await (const line of frameLines(readFrames(chunks))) lines.push(line);
    expect(lines).toEqual([
      { error: true, text: 'oops' },
      { error: false, text: 'first liné' },
      { error: false, text: 'last' },
    ]);
  }
});

test('tar files are read back as written', () => {
  const long = `${'deep/'.repeat(30)}file.txt`;
  const entries = readTar(
    writeTar([
      { name: 'a.txt', data: bytes('hi'), mode: 0o600, uid: 1000, gid: 100 },
      { name: long, data: bytes('x'.repeat(700)) },
      { name: 'folder', type: 'folder' },
    ]),
  );
  expect(entries.map(({ name, type, mode, uid, data }) => [name, type, mode, uid, data.byteLength])).toEqual([
    ['a.txt', 'file', 0o600, 1000, 2],
    [long, 'file', 0o644, 0, 700],
    ['folder', 'folder', 0o755, 0, 0],
  ]);
});

test('use is measured without the cache, on both versions of cgroups', () => {
  expect(readMemory({ read: '', memory_stats: { usage: 100, stats: { inactive_file: 30 } } })).toBe(70);
  expect(
    readMemory({ read: '', memory_stats: { usage: 100, stats: { total_inactive_file: 40, inactive_file: 10 } } }),
  ).toBe(60);
  expect(readMemory({ read: '', memory_stats: {} })).toBeUndefined();
  expect(readCpu({ at: 0, used: 0, system: 0 }, { at: 2000, used: 3e9, system: 0 })).toBe(1.5);
  expect(readCpu({ at: 0, used: 5, system: 0 }, { at: 2000, used: 1, system: 0 })).toBeUndefined();
});

test('log lines get their time and lose their colors', () => {
  expect(toLine('2027-01-01T03:50:22.106229947Z \u001b[32mINFO\u001b[0m ready\r', 'web')).toEqual({
    time: Date.parse('2027-01-01T03:50:22.106Z'),
    text: 'INFO ready',
    from: 'web',
  });
  expect(toLine('no time', undefined)).toEqual({ text: 'no time' });
});

test('the download of an image only goes forward', () => {
  const layers = new Layers();
  layers.add({ id: 'a', status: 'Pulling fs layer' });
  layers.add({ id: 'b', status: 'Already exists' });
  const half = layers.add({ id: 'a', status: 'Downloading', progressDetail: { current: 5, total: 10 } });
  expect(half).toBeCloseTo(0.7);
  expect(layers.add({ id: 'a', status: 'Downloading', progressDetail: { current: 1, total: 10 } })).toBe(half);
  expect(layers.add({ id: 'a', status: 'Pull complete' })).toBe(1);
  expect(layers.add({ status: 'Status: done' })).toBeUndefined();
});

describe('events', () => {
  const START = Date.parse('2027-01-01T10:00:00Z');
  const read = (...list: [seconds: number, action: string, more?: Partial<Happened>][]) =>
    toEvents(
      list.map(([seconds, action, more]) => ({ at: START + seconds * 1000, id: 'x', name: 'web', action, ...more })),
      () => ({ app: 'web', name: 'Web', part: 'web' }),
    ).map(({ type, reason, endedAt }) => [type, reason, endedAt && (endedAt - START) / 1000]);

  test('a restart is one event', () =>
    expect(read([0, 'kill'], [1, 'die', { code: 143 }], [1, 'stop'], [2, 'start'], [2, 'restart'])).toEqual([
      ['restart', undefined, undefined],
    ]));
  test('a stop by hand is no crash', () =>
    expect(read([0, 'kill'], [10, 'die', { code: 137 }], [10, 'stop'])).toEqual([['stop', undefined, undefined]]));
  test('a crash ends with the next start', () =>
    expect(read([0, 'die', { code: 1 }], [3, 'start'])).toEqual([['crash', 'Exit code 1', 3]]));
  test('out of memory is named', () =>
    expect(read([0, 'oom'], [0, 'die', { code: 137 }])).toEqual([['crash', 'Out of memory', undefined]]));
  test('a crash loop is one event', () =>
    expect(
      read([0, 'die', { code: 255 }], [1, 'start'], [2, 'die', { code: 255 }], [5, 'start'], [6, 'die', { code: 255 }]),
    ).toEqual([['crash', 'Exit code 255, 3 times', 6]]));
  test('a failed check is an outage until it passes', () =>
    expect(read([0, 'unhealthy'], [60, 'healthy'])).toEqual([['outage', 'Health check failed', 60]]));
  test('health checks and helpers are left out', () => {
    expect(
      readMessage({
        Type: 'container',
        Action: 'exec_start: curl',
        Actor: { ID: 'x', Attributes: { name: 'web' } },
        time: 1,
      }),
    ).toBeUndefined();
    expect(
      readMessage({
        Type: 'container',
        Action: 'start',
        Actor: { ID: 'x', Attributes: { name: 'y', 'labstead.helper': 'run' } },
        time: 1,
      }),
    ).toBeUndefined();
  });
});

test('facts of the machine are read', () => {
  const facts = readFacts([
    'machine-id 0123456789abcdef0123456789abcdef',
    'uuid 4C4C4544-0000-1000-8000-000000000000',
    'product 20XW',
    'vendor LENOVO',
    'chassis 10',
    'chip Example CPU',
    'route 1.1.1.1 via 192.0.2.1 dev wlan0 src 192.0.2.20 uid 0',
    'ip eth0 198.51.100.4/24',
    'ip docker0 172.17.0.1/16',
    'ip wlan0 192.0.2.20/24',
    'card docker0 no 02:42:00:00:00:01',
    'card eth0 yes 02:00:00:00:00:01',
    'card wlan0 yes 02:00:00:00:00:02',
    'usb 10c4:ea60 Silicon Labs Zigbee stick',
    'serial /dev/serial/by-id/usb-Silicon_Labs_Zigbee_stick-if00',
  ]);
  expect(facts).toMatchObject({
    type: 'physical',
    shape: 'laptop',
    model: 'LENOVO 20XW',
    ips: ['192.0.2.20', '198.51.100.4'],
    macs: ['02:00:00:00:00:01', '02:00:00:00:00:02'],
  });
  expect(facts.plugged).toEqual([
    {
      id: '10c4:ea60',
      name: 'Silicon Labs Zigbee stick',
      path: '/dev/serial/by-id/usb-Silicon_Labs_Zigbee_stick-if00',
    },
  ]);
  expect(readFacts(['container lxc', 'uuid x'])).not.toHaveProperty('uuid');
});

test('ports of other programs are found', () => {
  const text = `=tcp
   0: 00000000:1F90 00000000:0000 0A 00000000:00000000
   1: 0100007F:0016 0100007F:D431 01 00000000:00000000
=udp
   5: 00000000:0035 00000000:0000 07 00000000:00000000`;
  expect(readListening(text)).toEqual(['8080/tcp', '53/udp']);
});

test('the port is found in every message about a port that is taken', () => {
  const messages = [
    'driver failed programming external connectivity on endpoint x (8f44ab12): Bind for 0.0.0.0:39185 failed: port is already allocated',
    'failed to set up container networking: Bind for :::53 failed: port is already allocated',
    'failed to bind host port for 0.0.0.0:8096:172.17.0.2:80/tcp: listen tcp4 0.0.0.0:8096: bind: address already in use',
    'cannot bind tcp port :39186: address already in use',
  ];
  expect(messages.map(readPort)).toEqual([39185, 53, 8096, 39186]);
});
