import { HostError, HttpError } from '@labstead/sdk';
import type { Row } from '../_arr/api.ts';
import { type Any, type Client, defineClient, type Ids, type Job, ratioOf, sortOf } from '../_downloads/client.ts';

const PATH = '/transmission/rpc';
const MINUTE = 60_000;
const KB = 1000;
const fields = [
  'hashString',
  'name',
  'status',
  'percentDone',
  'sizeWhenDone',
  'haveValid',
  'rateDownload',
  'eta',
  'addedDate',
  'doneDate',
  'activityDate',
  'error',
  'errorString',
  'uploadRatio',
  'peersSendingToUs',
  'labels',
  'downloadDir',
];

let session = '';
async function call<T = Row>(lab: Any, method: string, args: Row = {}): Promise<T> {
  for (let round = 0; round < 2; round++) {
    const answer = await lab.fetch(PATH, {
      method: 'POST',
      json: { method, arguments: args },
      headers: session ? { 'X-Transmission-Session-Id': session } : {},
    });
    if (answer.status === 409) {
      session = answer.headers['x-transmission-session-id'] ?? '';
      if (session) continue;
    }
    if (!answer.ok) throw new HttpError(answer.status);
    const text = await answer.text();
    if (!/^\s*\{/.test(text)) throw new HostError('answer');
    const { result, arguments: found } = JSON.parse(text) as { result: string; arguments: T };
    if (result !== 'success') throw new Error(`Transmission says: ${result}`);
    return found;
  }
  throw new HostError('answer');
}

const known = new Map<string, Row>();
let fullAt = 0;
async function readAll(lab: Any): Promise<Row[]> {
  const whole = Date.now() - fullAt > 5 * MINUTE;
  const { torrents, removed = [] } = await call<{ torrents: Row[]; removed?: number[] }>(lab, 'torrent-get', {
    fields: ['id', ...fields],
    ...(whole ? {} : { ids: 'recently-active' }),
  });
  if (whole) {
    known.clear();
    fullAt = Date.now();
  }
  for (const row of torrents) known.set(String(row.id), row);
  for (const id of removed) known.delete(String(id));
  return [...known.values()];
}

const stateOf = ({ status, percentDone, error }: Row): Job['state'] => {
  if (error === 3) return 'failed';
  if (percentDone >= 1 && status !== 1 && status !== 2) return 'succeeded';
  return status === 0 ? 'stopped' : status === 3 || status === 1 ? 'scheduled' : 'running';
};
const jobOf = (row: Row): Job => {
  const state = stateOf(row);
  const active = Math.max(Number(row.activityDate ?? 0), Number(row.addedDate ?? 0)) * 1000;
  return {
    id: String(row.hashString),
    name: String(row.name),
    state,
    type: sortOf([...(row.labels ?? []), row.downloadDir].join(' ')),
    note: state === 'succeeded' ? ratioOf(row.uploadRatio) : undefined,
    progress: Number(row.percentDone ?? 0) * 100,
    size: row.sizeWhenDone > 0 ? row.sizeWhenDone : undefined,
    speed: state === 'succeeded' ? undefined : Number(row.rateDownload ?? 0),
    timeLeft: row.eta > 0 ? row.eta * 1000 : undefined,
    addedAt: row.addedDate > 0 ? row.addedDate * 1000 : undefined,
    doneAt: row.doneDate > 0 ? row.doneDate * 1000 : undefined,
    problem: state === 'failed' ? String(row.errorString || 'Local error') : undefined,
    seeders: state === 'running' ? Number(row.peersSendingToUs ?? 0) : undefined,
    idleSince: active || undefined,
  };
};

const act = async (lab: Any, method: string, ids: Ids, more: Row = {}) => {
  await call(lab, method, { ...(ids === 'all' ? {} : { ids }), ...more });
  fullAt = 0;
};

async function readSpace(lab: Any, path: string): Promise<Row> {
  const parent = path.replace(/\/+[^/]*\/*$/, '') || '/';
  for (const one of [path, parent]) {
    const space: Row = await call(lab, 'free-space', { path: one }).catch(() => ({}));
    if (space['size-bytes'] >= 0) return space;
  }
  return {};
}

const client: Client = {
  list: async (lab) => (await readAll(lab)).map(jobOf),
  space: async (lab) => {
    const [settings, stats] = await Promise.all([call(lab, 'session-get'), call(lab, 'session-stats')]);
    const path = settings['download-dir'] as string;
    const space = await readSpace(lab, path);
    const size = Number(space.total_size ?? space.totalSize ?? 0);
    const total = stats['cumulative-stats'] ?? {};
    const slow = settings['alt-speed-enabled'];
    const limit = slow
      ? settings['alt-speed-down']
      : settings['speed-limit-down-enabled']
        ? settings['speed-limit-down']
        : 0;
    return {
      path,
      free: space['size-bytes'] >= 0 ? space['size-bytes'] : undefined,
      size: size > 0 ? size : undefined,
      stored: [...known.values()].reduce((sum, { haveValid = 0 }) => sum + haveValid, 0),
      limit: Number(limit) * KB,
      stats: [
        {
          id: 'ratio',
          name: 'Ratio',
          value: total.downloadedBytes ? Number((total.uploadedBytes / total.downloadedBytes).toFixed(2)) : 0,
        },
      ],
    };
  },
  pause: (lab, ids) => act(lab, 'torrent-stop', ids),
  resume: (lab, ids) => act(lab, 'torrent-start', ids),
  remove: (lab, ids, files) => act(lab, 'torrent-remove', ids, { 'delete-local-data': files }),
  limit: (lab, { download, upload }) =>
    call(lab, 'session-set', {
      'speed-limit-down-enabled': Boolean(download),
      ...(download ? { 'speed-limit-down': Math.max(1, Math.round(download / KB)) } : {}),
      'speed-limit-up-enabled': Boolean(upload),
      ...(upload ? { 'speed-limit-up': Math.max(1, Math.round(upload / KB)) } : {}),
    }),
  slow: (lab, on) => call(lab, 'session-set', { 'alt-speed-enabled': on }),
};

export default defineClient({
  id: 'transmission',
  name: 'Transmission',
  what: 'Downloads, speed and free space',
  popular: 66,
  about: 'Shows torrents with their progress and problems, pauses and removes them, and slows them down.',
  page: '/transmission/web/',
  finds: {
    images: [
      'lscr.io/linuxserver/transmission',
      'linuxserver/transmission',
      'ghcr.io/linuxserver/transmission',
      'haugene/transmission-openvpn',
      'ghcr.io/haugene/transmission-openvpn',
    ],
    charts: ['transmission', 'transmission-openvpn'],
    port: 9091,
    probe: { path: PATH, header: 'x-transmission-session-id' },
    unlock: [
      { field: 'user', env: 'USER' },
      { field: 'password', env: 'PASS' },
      { field: 'user', env: 'TRANSMISSION_RPC_USERNAME' },
      { field: 'password', env: 'TRANSMISSION_RPC_PASSWORD' },
    ],
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:9091' },
      user: { type: 'text', label: 'Username', optional: true },
      password: { type: 'secret', label: 'Password', optional: true },
    },
    basic: { user: '{user}', password: '{password}' },
    guide: {
      get: 'Find password',
      steps: [
        'In a container, look at the variables *USER* and *PASS*',
        'Elsewhere, look at *rpc-username* in *settings.json*',
        'Leave both empty when Transmission opens without a sign-in',
      ],
      access: 'Everything in Transmission',
      why: 'Transmission has one account, and it allows everything',
      wide: true,
      open: { label: 'Open app', path: '/transmission/web/' },
      docs: 'https://github.com/transmission/transmission/blob/main/docs/rpc-spec.md',
    },
    test: async (lab: Any) => {
      const { version } = await call<{ version?: string }>(lab, 'session-get').catch((error: unknown) => {
        if (error instanceof HttpError && error.status === 403)
          throw new Error('Transmission refuses this address. Add it to rpc-whitelist');
        if (error instanceof HttpError && error.status === 421)
          throw new Error('Transmission refuses this name. Add it to rpc-host-whitelist');
        if (error instanceof HostError && (error.code === 'missing' || error.code === 'answer'))
          throw new Error('There is no Transmission at this address');
        throw error;
      });
      return { name: 'Transmission', version: String(version ?? '').split(' ', 1)[0] };
    },
  },
  client,
});
