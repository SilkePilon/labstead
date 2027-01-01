import { HostError } from '@labstead/sdk';
import type { Row } from '../_arr/api.ts';
import { type Any, type Client, defineClient, type Job, sortOf } from '../_downloads/client.ts';

const MIB = 1024 ** 2;
const KIB = 1024;
const MINUTE = 60_000;
const LIMIT = 'limit';

async function call<T = Row>(lab: Any, method: string, params: unknown[] = []): Promise<T> {
  const answer = await lab.post<{ result?: T; error?: Row } | string>('/jsonrpc', { method, params });
  if (!answer || typeof answer !== 'object') throw new Error('There is no NZBGet at this address');
  if (answer.error) throw new Error(`NZBGet says: ${answer.error.message}`);
  return answer.result as T;
}

const idOf = ({ Parameters, NZBID }: Row) =>
  String((Parameters as Row[] | undefined)?.find(({ Name }) => Name === 'drone')?.Value ?? NZBID);

const queued = (row: Row, status: Row, first: boolean): Job => {
  const size = Number(row.FileSizeMB) * MIB;
  const left = Math.max(0, Number(row.RemainingSizeMB) - Number(row.PausedSizeMB ?? 0)) * MIB;
  const word = String(row.Status);
  const paused = word === 'PAUSED' || (status.DownloadPaused && /^(QUEUED|DOWNLOADING)$/.test(word));
  const speed = first && !paused ? Number(status.DownloadRate) : 0;
  const health = Number(row.Health ?? 1000) < Number(row.CriticalHealth ?? 0);
  return {
    id: idOf(row),
    name: String(row.NZBName),
    state: paused ? 'stopped' : word === 'QUEUED' ? 'scheduled' : 'running',
    type: sortOf(row.Category),
    note: row.Category || undefined,
    progress: size > 0 ? ((size - Number(row.RemainingSizeMB) * MIB) / size) * 100 : 0,
    size: size || undefined,
    speed,
    timeLeft: speed > 0 && left > 0 ? (left / speed) * 1000 : undefined,
    problem: health ? 'Parts are missing on the server' : undefined,
  };
};
const problems: Record<string, string> = {
  HEALTH: 'Parts are missing on the server',
  PAR: 'Repair failed',
  UNPACK: 'Unpacking failed',
  MOVE: 'Files could not be moved',
  SCRIPT: 'A script failed',
  SPACE: 'Disk is full',
  PASSWORD: 'Password required',
  BAD: 'Marked as bad',
  SCAN: 'The NZB file cannot be read',
  FETCH: 'The NZB file could not be loaded',
};
const ended = (row: Row): Job | undefined => {
  const [result = '', why = ''] = String(row.Status).split('/');
  if (result === 'DELETED' && why !== 'HEALTH') return undefined;
  const bad = result === 'FAILURE' || result === 'DELETED' || (result === 'WARNING' && /SPACE|PASSWORD/.test(why));
  return {
    id: idOf(row),
    name: String(row.Name ?? row.NZBName),
    state: bad ? 'failed' : 'succeeded',
    type: sortOf(row.Category),
    note: row.Category || undefined,
    progress: 100,
    size: Number(row.FileSizeMB) * MIB || undefined,
    doneAt: Number(row.HistoryTime) * 1000,
    problem: bad ? (problems[why] ?? 'Download failed') : undefined,
  };
};

const HISTORY_MOST = 20;
const WEEK = 7 * 24 * 60 * MINUTE;
let past: { at: number; list: Job[] } = { at: 0, list: [] };
async function readPast(lab: Any): Promise<Job[]> {
  if (Date.now() - past.at < MINUTE) return past.list;
  const rows = await call<Row[]>(lab, 'history', [false]);
  const list = rows
    .slice(0, HISTORY_MOST * 5)
    .flatMap((row) => ended(row) ?? [])
    .filter(({ doneAt = 0 }) => Date.now() - doneAt < WEEK);
  past = { at: Date.now(), list: list.slice(0, HISTORY_MOST * 2) };
  return past.list;
}
const numbersOf = async (lab: Any, list: 'queue' | 'history') => {
  const rows = await call<Row[]>(lab, list === 'queue' ? 'listgroups' : 'history', [list === 'queue' ? 0 : false]);
  return new Map(rows.map((row) => [idOf(row), Number(row.NZBID)]));
};
const edit = async (lab: Any, command: string, numbers: number[]) => {
  const done = numbers.length > 0 && (await call<boolean>(lab, 'editqueue', [command, '', numbers]));
  past.at = 0;
  if (!done) throw new Error('This download is no longer there');
};
const change = async (lab: Any, command: string, ids: string[]) => {
  const numbers = await numbersOf(lab, command.startsWith('Group') ? 'queue' : 'history');
  await edit(
    lab,
    command,
    ids.flatMap((id) => numbers.get(id) ?? []),
  );
};
const setLimit = (lab: Any, bytes: number | undefined) =>
  call(lab, 'rate', [bytes ? Math.max(1, Math.round(bytes / KIB)) : 0]);

const client: Client = {
  list: async (lab) => {
    const [rows, status, old] = await Promise.all([
      call<Row[]>(lab, 'listgroups', [0]),
      call(lab, 'status'),
      readPast(lab),
    ]);
    const active = rows.find(({ Status }) => Status === 'DOWNLOADING');
    return [...rows.map((row) => queued(row, status, row === active)), ...old];
  },
  space: async (lab) => {
    const [status, config, rows] = await Promise.all([
      call(lab, 'status'),
      call<Row[]>(lab, 'config'),
      call<Row[]>(lab, 'listgroups', [0]),
    ]);
    const option = (name: string) => config.find((row) => row.Name === name)?.Value as string | undefined;
    const path = option('DestDir')?.replace('${MainDir}', option('MainDir') ?? '');
    const size = Number(status.TotalDiskSpaceMB ?? 0) * MIB;
    return {
      path: path?.startsWith('/') ? path : undefined,
      free: Number(status.FreeDiskSpaceMB) * MIB,
      size: size || undefined,
      stored: rows.reduce((sum, row) => sum + Math.max(0, row.FileSizeMB - row.RemainingSizeMB) * MIB, 0),
      limit: Number(status.DownloadLimit) || undefined,
    };
  },
  pause: (lab, ids) => (ids === 'all' ? call(lab, 'pausedownload') : change(lab, 'GroupPause', ids)),
  resume: async (lab, ids) => {
    if (ids === 'all') return call(lab, 'resumedownload');
    await change(lab, 'GroupResume', ids);
    if ((await call(lab, 'status')).DownloadPaused) await call(lab, 'resumedownload');
  },
  retry: (lab, id) => change(lab, 'HistoryRedownload', [id]),
  remove: async (lab, ids, files) => {
    const now = await numbersOf(lab, 'queue');
    for (const id of ids)
      await change(lab, now.has(id) ? 'GroupFinalDelete' : files ? 'HistoryFinalDelete' : 'HistoryDelete', [id]);
  },
  limit: (lab, { download }) => setLimit(lab, download),
  slow: async (lab, on) => {
    const before = await lab.keep.get<number>(LIMIT);
    if (on === (before !== undefined)) return;
    if (on) await lab.keep.set(LIMIT, Number((await call(lab, 'status')).DownloadLimit));
    await setLimit(lab, on ? lab.settings.slowSpeed : before);
    if (!on) await lab.keep.delete(LIMIT);
  },
};

export default defineClient({
  id: 'nzbget',
  name: 'NZBGet',
  what: 'Downloads, speed and free space',
  popular: 51,
  about: 'Shows the queue and failed downloads, pauses, retries and removes them, and slows them down.',
  slowSpeed: true,
  uploads: false,
  finds: {
    images: [
      'nzbgetcom/nzbget',
      'ghcr.io/nzbgetcom/nzbget',
      'lscr.io/linuxserver/nzbget',
      'linuxserver/nzbget',
      'ghcr.io/linuxserver/nzbget',
      'ghcr.io/hotio/nzbget',
    ],
    charts: ['nzbget'],
    port: 6789,
    probe: { path: '/', header: 'www-authenticate: Basic realm="NZBGet' },
    unlock: [
      { field: 'user', env: 'NZBGET_USER' },
      { field: 'password', env: 'NZBGET_PASS' },
      { field: 'user', file: '/config/nzbget.conf', pattern: '^ControlUsername=(.+)$' },
      { field: 'password', file: '/config/nzbget.conf', pattern: '^ControlPassword=(.+)$' },
    ],
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:6789' },
      user: { type: 'text', label: 'Username', default: 'nzbget' },
      password: { type: 'secret', label: 'Password' },
    },
    basic: { user: '{user}', password: '{password}' },
    guide: {
      get: 'Find password',
      steps: ['Open *Settings*, then *Security*', 'Look at *ControlUsername* and *ControlPassword*'],
      access: 'Everything in NZBGet',
      why: 'The account with restrictions in NZBGet cannot pause or remove',
      wide: true,
      open: { label: 'Open NZBGet', path: '/' },
      docs: 'https://nzbget.com/documentation/api/',
    },
    test: async (lab: Any) => {
      const version = await call<string>(lab, 'version').catch((error: unknown) => {
        if (error instanceof HostError && error.code === 'missing')
          throw new Error('There is no NZBGet at this address');
        throw error;
      });
      await call(lab, 'status');
      return { name: 'NZBGet', version: String(version) };
    },
  },
  client,
});
