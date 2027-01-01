import { HostError } from '@labstead/sdk';
import type { Row } from '../_arr/api.ts';
import { type Any, type Client, defineClient, type Ids, type Job, ratioOf, sortOf } from '../_downloads/client.ts';

const KIB = 1024;
const MANY = 500;
const LIMIT = 'limit';
const keys = [
  'name',
  'state',
  'progress',
  'total_wanted',
  'total_done',
  'download_payload_rate',
  'eta',
  'time_added',
  'completed_time',
  'ratio',
  'num_seeds',
  'message',
  'label',
  'save_path',
  'time_since_transfer',
];
const openStates = ['Downloading', 'Queued', 'Paused', 'Checking', 'Error', 'Moving', 'Allocating'];
const states: Record<string, Job['state']> = { Paused: 'stopped', Queued: 'scheduled', Error: 'failed' };
const SIGNED_OUT = 1;

async function send<T>(lab: Any, method: string, params: unknown[]): Promise<{ result: T; error: Row | null }> {
  const answer = await lab.post<{ result: T; error: Row | null } | string>('/json', { method, params, id: 1 });
  if (!answer || typeof answer !== 'object' || !('result' in answer))
    throw new Error('There is no Deluge at this address');
  return answer;
}
async function connect(lab: Any): Promise<void> {
  const { result: ok } = await send<boolean>(lab, 'auth.login', [lab.secret('password')]);
  if (!ok) throw new HostError('login');
  if ((await send<boolean>(lab, 'web.connected', [])).result) return;
  const { result: hosts } = await send<string[][]>(lab, 'web.get_hosts', []);
  const [host] = hosts[0] ?? [];
  if (!host) throw new Error('The web page of Deluge knows no daemon. Add one in its Connection Manager');
  const { error } = await send(lab, 'web.connect', [host]);
  if (error) throw new Error(`Deluge cannot reach its daemon: ${error.message}`);
}
async function call<T = Row>(lab: Any, method: string, ...params: unknown[]): Promise<T> {
  let answer = await send<T>(lab, method, params);
  const lost = (found: { error: Row | null; result: unknown }) =>
    found.error?.code === SIGNED_OUT || (found.error?.code === 2 && /unknown method/i.test(found.error.message));
  if (lost(answer) || (method === 'web.update_ui' && !(answer.result as Row)?.connected)) {
    await connect(lab);
    answer = await send<T>(lab, method, params);
  }
  if (answer.error) throw new Error(`Deluge says: ${answer.error.message}`);
  return answer.result;
}

let total = 0;
async function readAll(lab: Any): Promise<Row> {
  const answer = await call(lab, 'web.update_ui', keys, total > MANY ? { state: openStates } : {});
  const counts = new Map<string, number>(answer.filters?.state ?? []);
  total = counts.get('All') ?? Object.keys(answer.torrents ?? {}).length;
  return answer;
}

const jobOf = ([id, row]: [string, Row]): Job => {
  const done = row.progress >= 100 && row.state !== 'Checking' && row.state !== 'Error';
  const waited = Number(row.time_since_transfer ?? -1);
  const added = Number(row.time_added ?? 0) * 1000;
  return {
    id,
    name: String(row.name),
    state: done ? 'succeeded' : (states[row.state] ?? 'running'),
    type: sortOf([row.label, row.save_path].filter(Boolean).join(' ')),
    note: done ? ratioOf(row.ratio) : row.label || undefined,
    progress: Number(row.progress ?? 0),
    size: row.total_wanted > 0 ? row.total_wanted : undefined,
    speed: done ? undefined : Number(row.download_payload_rate ?? 0),
    timeLeft: row.eta > 0 ? row.eta * 1000 : undefined,
    addedAt: added || undefined,
    doneAt: row.completed_time > 0 ? row.completed_time * 1000 : undefined,
    problem: row.state === 'Error' ? String(row.message || 'Error') : undefined,
    seeders: row.state === 'Downloading' ? Number(row.num_seeds ?? 0) : undefined,
    idleSince: waited > 0 ? Date.now() - waited * 1000 : added || undefined,
  };
};

const idsOf = async (lab: Any, ids: Ids) => (ids === 'all' ? call<string[]>(lab, 'core.get_session_state') : ids);
const speedOf = (bytes: number | undefined) => (bytes ? Math.max(1, bytes / KIB) : -1);
const readLimit = async (lab: Any) =>
  Number((await call(lab, 'core.get_config_values', ['max_download_speed'])).max_download_speed);

const client: Client = {
  list: async (lab) => Object.entries<Row>((await readAll(lab)).torrents ?? {}).map(jobOf),
  space: async (lab) => {
    const [{ stats, torrents = {} }, config] = await Promise.all([
      readAll(lab),
      call(lab, 'core.get_config_values', ['download_location', 'max_download_speed']),
    ]);
    const list = Object.values<Row>(torrents);
    return {
      path: config.download_location,
      free: stats.free_space >= 0 ? stats.free_space : undefined,
      stored: list.reduce((sum, { total_done = 0 }) => sum + total_done, 0),
      limit: config.max_download_speed > 0 ? config.max_download_speed * KIB : undefined,
      stats: [{ id: 'torrents', name: 'Torrents', value: total, unit: 'torrents' }],
    };
  },
  pause: async (lab, ids) => call(lab, 'core.pause_torrents', await idsOf(lab, ids)),
  resume: async (lab, ids) => call(lab, 'core.resume_torrents', await idsOf(lab, ids)),
  remove: async (lab, ids, files) => {
    for (const id of ids) await call(lab, 'core.remove_torrent', id, files);
  },
  limit: (lab, { download, upload }) =>
    call(lab, 'core.set_config', { max_download_speed: speedOf(download), max_upload_speed: speedOf(upload) }),
  slow: async (lab, on) => {
    const before = await lab.keep.get<number>(LIMIT);
    if (on === (before !== undefined)) return;
    if (on) await lab.keep.set(LIMIT, await readLimit(lab));
    await call(lab, 'core.set_config', { max_download_speed: on ? speedOf(lab.settings.slowSpeed) : (before ?? -1) });
    if (!on) await lab.keep.delete(LIMIT);
  },
};

export default defineClient({
  id: 'deluge',
  name: 'Deluge',
  what: 'Downloads, speed and free space',
  popular: 53,
  about: 'Shows torrents with their progress and problems, pauses and removes them, and slows them down.',
  slowSpeed: true,
  finds: {
    images: [
      'lscr.io/linuxserver/deluge',
      'linuxserver/deluge',
      'ghcr.io/linuxserver/deluge',
      'ghcr.io/binhex/arch-delugevpn',
      'binhex/arch-delugevpn',
      'ghcr.io/binhex/arch-deluge',
      'binhex/arch-deluge',
    ],
    charts: ['deluge'],
    port: 8112,
    probe: { path: '/', contains: '<title>Deluge' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8112' },
      password: { type: 'secret', label: 'Password' },
    },
    cookies: true,
    guide: {
      get: 'Find password',
      steps: [
        'Use the password of the web page. The first one is *deluge*',
        'To change it, open *Preferences*, then *Interface*, and look at *WebUI Password*',
      ],
      access: 'Everything in Deluge',
      why: 'The web page of Deluge has one password, and it allows everything',
      wide: true,
      open: { label: 'Open Deluge', path: '/' },
      docs: 'https://deluge.readthedocs.io/en/latest/devguide/how-to/curl-jsonrpc.html',
    },
    test: async (lab: Any) => {
      await connect(lab);
      const version = await call<string>(lab, 'daemon.get_version').catch(() => call<string>(lab, 'daemon.info'));
      return { name: 'Deluge', version: String(version) };
    },
  },
  client,
});
