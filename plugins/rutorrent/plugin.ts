import { HostError, HttpError } from '@labstead/sdk';
import type { Row } from '../_arr/api.ts';
import { type Any, type Client, defineClient, type Ids, type Job, ratioOf, sortOf } from '../_downloads/client.ts';

const PATH = '/plugins/httprpc/action.php';
const LIMIT = 'limit';
const ENDLESS = 327_625 * 1024;
const NOT_READY = 'ruTorrent cannot reach rTorrent';

const post = async (lab: Any, body: string): Promise<unknown> => {
  const answer = await lab.fetch(PATH, {
    method: 'POST',
    body,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  });
  const text = await answer.text();
  if (answer.status === 500 && /XMLRPC/i.test(text)) return undefined;
  if (!answer.ok) throw new HttpError(answer.status);
  if (!/^\s*[[{]/.test(text)) return undefined;
  return JSON.parse(text);
};
async function call<T>(lab: Any, mode: string, more: [string, string][] = []): Promise<T> {
  const body = [['mode', mode], ...more].map(([name, value]) => `${name}=${encodeURIComponent(value!)}`).join('&');
  const found = await post(lab, body);
  if (found) return found as T;
  const started = await lab.fetch('/php/getplugins.php');
  if (!started.ok) throw new HttpError(started.status);
  const again = await post(lab, body);
  if (!again) throw new Error(NOT_READY);
  return again as T;
}

const secondsOf = (value: unknown) => (Number.parseInt(String(value), 10) || 0) * 1000;
const textOf = (label: string) => {
  try {
    return decodeURIComponent(label);
  } catch {
    return label;
  }
};

const jobOf = ([hash, row]: [string, string[]]): Job => {
  const number = (index: number) => Number(row[index] ?? 0);
  const [open, checking, started] = [number(0) !== 0, number(1) !== 0 || number(23) !== 0, number(3) !== 0];
  const [name = hash, size, left] = [row[4], number(5), number(19)];
  const message = (row[29] ?? '').trim();
  const broken = message !== '' && !/^Tracker:/i.test(message);
  const done = size > 0 && left === 0 && !checking;
  const state = broken ? 'failed' : done ? 'succeeded' : checking || (open && started) ? 'running' : 'stopped';
  const speed = number(12);
  const label = textOf(row[14] ?? '');
  const added = secondsOf(row[34]);
  const changed = secondsOf(row[21]);
  return {
    id: hash.toLowerCase(),
    name,
    state,
    type: sortOf([label, row[25]].join(' ')),
    note: done ? ratioOf(number(10) / 1000) : label || undefined,
    progress: size > 0 ? ((size - left) / size) * 100 : 0,
    size: size || undefined,
    speed: done ? undefined : speed,
    timeLeft: speed > 0 && left > 0 ? (left / speed) * 1000 : undefined,
    addedAt: added || undefined,
    doneAt: secondsOf(row[35]) || changed || undefined,
    problem: broken ? message.replace(/^\[|\]$/g, '').slice(0, 160) : undefined,
    seeders: state === 'running' && !checking ? number(18) : undefined,
    idleSince: Math.max(added, changed) || undefined,
  };
};

const readAll = async (lab: Any) =>
  (
    await call<{ t?: Record<string, string[]> }>(lab, 'list', [
      ['cmd', 'd.custom=addtime'],
      ['cmd', 'd.custom=seedingtime'],
    ])
  ).t ?? {};
const act = async (lab: Any, mode: string, ids: Ids) => {
  const hashes = ids === 'all' ? Object.keys(await readAll(lab)) : ids.map((id) => id.toUpperCase());
  if (hashes.length)
    await call(
      lab,
      mode,
      hashes.map((hash) => ['hash', hash]),
    );
};
const setSpeed = (lab: Any, mode: 'setdl' | 'setul', bytes: number | undefined) =>
  call(lab, mode, [['s', String(Math.round(bytes || ENDLESS))]]);
const readLimit = async (lab: Any) => {
  const [, , , download = 0] = (await call<string[]>(lab, 'ttl')).map(Number);
  return download >= ENDLESS ? 0 : download;
};
const markForDeletion = (lab: Any, hash: string) =>
  lab.fetch(PATH, {
    method: 'POST',
    headers: { 'Content-Type': 'text/xml' },
    body: `<?xml version="1.0"?><methodCall><methodName>d.custom5.set</methodName><params><param><value><string>${hash}</string></value></param><param><value><string>1</string></value></param></params></methodCall>`,
  });

const client: Client = {
  list: async (lab) => Object.entries(await readAll(lab)).map(jobOf),
  space: async (lab) => {
    const [limit, settings, disk, torrents] = await Promise.all([
      readLimit(lab),
      call<unknown[]>(lab, 'stg').catch((): unknown[] => []),
      lab.get<Row | string>('/plugins/diskspace/action.php').catch((): Row => ({})),
      readAll(lab),
    ]);
    const space = typeof disk === 'object' && disk ? disk : {};
    const list = Object.values(torrents);
    const path = settings.slice(0, 6).find((value) => typeof value === 'string' && value.startsWith('/'));
    return {
      path: path as string | undefined,
      free: space.total > 0 ? space.free : undefined,
      size: space.total > 0 ? space.total : undefined,
      stored: list.reduce((sum, row) => sum + Math.max(0, Number(row[5]) - Number(row[19])), 0),
      limit,
      stats: [{ id: 'torrents', name: 'Torrents', value: list.length, unit: 'torrents' }],
    };
  },
  pause: (lab, ids) => act(lab, 'pause', ids),
  resume: (lab, ids) => act(lab, 'start', ids),
  remove: async (lab, ids, files) => {
    for (const id of ids) {
      const hash = id.toUpperCase();
      if (files && (await post(lab, `mode=removewithdata&hash=${hash}&v=1`))) continue;
      if (files) await markForDeletion(lab, hash);
      await act(lab, 'remove', [hash]);
    }
  },
  limit: async (lab, { download, upload }) => {
    await setSpeed(lab, 'setdl', download);
    await setSpeed(lab, 'setul', upload);
  },
  slow: async (lab, on) => {
    const before = await lab.keep.get<number>(LIMIT);
    if (on === (before !== undefined)) return;
    if (on) await lab.keep.set(LIMIT, await readLimit(lab));
    await setSpeed(lab, 'setdl', on ? lab.settings.slowSpeed : before);
    if (!on) await lab.keep.delete(LIMIT);
  },
};

export default defineClient({
  id: 'rutorrent',
  name: 'ruTorrent',
  what: 'Downloads, speed and free space',
  popular: 24,
  about: 'Shows torrents of rTorrent with their progress and problems, pauses and removes them, and slows them down.',
  every: '15s',
  slowSpeed: true,
  finds: {
    images: [
      'crazymax/rtorrent-rutorrent',
      'ghcr.io/crazy-max/rtorrent-rutorrent',
      'lscr.io/linuxserver/rutorrent',
      'linuxserver/rutorrent',
      'ghcr.io/linuxserver/rutorrent',
    ],
    charts: ['rutorrent'],
    ports: [8080, 80],
    probe: { path: '/js/webui.js', contains: 'theWebUI' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8080' },
      user: { type: 'text', label: 'Username', optional: true },
      password: { type: 'secret', label: 'Password', optional: true },
    },
    basic: { user: '{user}', password: '{password}' },
    guide: {
      get: 'Find password',
      steps: [
        'Use the username and password that the browser asks for',
        'Leave both empty when ruTorrent opens without a sign-in',
      ],
      access: 'Everything in ruTorrent',
      why: 'ruTorrent has no accounts with fewer permissions',
      wide: true,
      open: { label: 'Open ruTorrent', path: '/' },
      docs: 'https://github.com/Novik/ruTorrent/wiki/PluginHTTPRPC',
    },
    test: async (lab: Any) => {
      await readAll(lab).catch((error: unknown) => {
        if (error instanceof HostError && error.code === 'missing')
          throw new Error('There is no ruTorrent here, or its plugin httprpc is off');
        throw error;
      });
      const script = await lab.get<string>('/js/webui.js').catch(() => '');
      const [, version] = /version:\s*["']([\d.]+)/.exec(String(script)) ?? [];
      return { name: 'ruTorrent', version };
    },
  },
  client,
});
