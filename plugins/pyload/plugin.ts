import { HostError } from '@labstead/sdk';
import type { Row } from '../_arr/api.ts';
import { type Any, type Client, defineClient, type Job, sortOf } from '../_downloads/client.ts';

const KIB = 1024;
const LIMIT = 'limit';
const api = (path: string) => `/api/${path}`;
const FINISHED = new Set([0, 4]);
const FAILED = new Set([1, 6, 8, 9]);

const problemOf = ({ error, statusmsg }: Row) => {
  const text = String(error || statusmsg || 'Download failed')
    .split('|', 1)[0]!
    .trim();
  return /^(temp\.? ?)?offline$/i.test(text) ? 'File not found' : text.slice(0, 160);
};
const sumOf = (rows: Row[], key: string) => rows.reduce((sum, row) => sum + Number(row[key] ?? 0), 0);
const jobOf = (pack: Row, active: Row[], paused: boolean): Job => {
  const links = (pack.links ?? []) as Row[];
  const mine = active.filter(({ package_id }) => package_id === pack.pid);
  const speed = sumOf(mine, 'speed');
  const fetched = mine.reduce((sum, row) => sum + Math.max(0, Number(row.size) - Number(row.bleft)), 0);
  const size = Math.max(Number(pack.sizetotal ?? 0), sumOf(mine, 'size'));
  const done = Math.min(size, Number(pack.sizedone ?? 0) + fetched);
  const finished = links.length
    ? links.every(({ status }) => FINISHED.has(status))
    : pack.linksdone === pack.linkstotal;
  const waits = links.some(({ status }) => !FINISHED.has(status) && !FAILED.has(status));
  const broken = links.find(({ status }) => FAILED.has(status));
  const state = finished
    ? 'succeeded'
    : mine.length
      ? 'running'
      : broken && !waits
        ? 'failed'
        : paused
          ? 'stopped'
          : 'scheduled';
  const count = Number(pack.linkstotal ?? links.length);
  return {
    id: String(pack.pid),
    name: String(pack.name),
    state,
    type: sortOf(pack.folder),
    note: count > 1 ? `${pack.linksdone ?? 0} of ${count} files` : pack.site || undefined,
    progress: finished ? 100 : size > 0 ? (done / size) * 100 : 0,
    size: size || undefined,
    speed: mine.length ? speed : undefined,
    timeLeft: speed > 0 && size > done ? ((size - done) / speed) * 1000 : undefined,
    problem: state === 'failed' ? problemOf(broken!) : undefined,
  };
};

const config = (category: string, option: string) => ({ category, option, section: 'core' });
const readConfig = (lab: Any, category: string, option: string) =>
  lab.get<unknown>(api('get_config_value'), { query: config(category, option) });
const writeConfig = (lab: Any, category: string, option: string, value: string | number) =>
  lab.post(api('set_config_value'), { ...config(category, option), value: String(value) });
const isOn = (value: unknown) => value === true || /^(true|1)$/i.test(String(value));
const readLimit = async (lab: Any) => {
  const [on, speed] = await Promise.all([
    readConfig(lab, 'download', 'limit_speed'),
    readConfig(lab, 'download', 'max_speed'),
  ]);
  return isOn(on) && Number(speed) > 0 ? Number(speed) * KIB : 0;
};
const setLimit = async (lab: Any, bytes: number | undefined) => {
  if (bytes) await writeConfig(lab, 'download', 'max_speed', Math.max(1, Math.round(bytes / KIB)));
  await writeConfig(lab, 'download', 'limit_speed', bytes ? 'True' : 'False');
};

const client: Client = {
  list: async (lab) => {
    const [packs, active, status] = await Promise.all([
      lab.get<Row[] | string>(api('get_queue_data')),
      lab.get<Row[]>(api('status_downloads')),
      lab.get<Row>(api('status_server')),
    ]);
    if (!Array.isArray(packs)) throw new HostError('answer');
    return packs.map((pack) => jobOf(pack, active, Boolean(status.pause)));
  },
  space: async (lab) => {
    const [free, folder, limit, packs] = await Promise.all([
      lab.get<number>(api('free_space')),
      readConfig(lab, 'general', 'storage_folder').catch(() => undefined),
      readLimit(lab).catch(() => 0),
      lab.get<Row[]>(api('get_queue')),
    ]);
    return {
      path: typeof folder === 'string' && folder.startsWith('/') ? folder : undefined,
      free: Number(free) >= 0 ? Number(free) : undefined,
      stored: packs.reduce((sum, { sizedone }) => sum + Number(sizedone ?? 0), 0),
      limit,
    };
  },
  pause: (lab) => lab.post(api('pause_server')),
  resume: (lab) => lab.post(api('unpause_server')),
  retry: (lab, id) => lab.post(api('restart_package'), undefined, { query: { package_id: id } }),
  remove: (lab, ids) => lab.post(api('delete_packages'), { package_ids: ids.map(Number) }),
  limit: (lab, { download }) => setLimit(lab, download),
  slow: async (lab, on) => {
    const before = await lab.keep.get<number>(LIMIT);
    if (on === (before !== undefined)) return;
    if (on) await lab.keep.set(LIMIT, await readLimit(lab));
    await setLimit(lab, on ? lab.settings.slowSpeed : before);
    if (!on) await lab.keep.delete(LIMIT);
  },
};

export default defineClient({
  id: 'pyload',
  name: 'pyLoad',
  what: 'Downloads, speed and free space',
  popular: 35,
  about:
    'Shows packages with their progress and errors, retries and removes them, and pauses or slows down everything.',
  page: '/queue',
  every: '15s',
  slowSpeed: true,
  uploads: false,
  together: true,
  finds: {
    images: [
      'lscr.io/linuxserver/pyload-ng',
      'linuxserver/pyload-ng',
      'ghcr.io/linuxserver/pyload-ng',
      'pyload/pyload',
    ],
    charts: ['pyload', 'pyload-ng'],
    port: 8000,
    probe: { path: '/login', contains: 'pyLoad' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8000' },
      key: { type: 'secret', label: 'API key' },
    },
    headers: { 'X-API-Key': '{key}' },
    guide: {
      get: 'Create API key',
      steps: [
        'Open *Settings*, then *Users*',
        'Open the menu of the user and choose *Manage API Keys*',
        'Choose *Generate*, enter a name and copy the key. It is only shown once',
      ],
      access: 'Everything the user may do',
      open: { label: 'Open settings', path: '/settings' },
      docs: 'https://github.com/pyload/pyload/wiki/How-to-use-the-API',
    },
    test: async (lab: Any) => {
      const version = await lab.get<unknown>(api('get_server_version')).catch((error: unknown) => {
        if (error instanceof HostError && error.code === 'missing')
          throw new Error('There is no pyLoad with API keys here. Check the address and the version');
        throw error;
      });
      const [found] = /\d+\.\d+[\w.]*/.exec(String(version)) ?? [];
      if (!found || /</.test(String(version))) throw new Error('There is no pyLoad at this address');
      return { name: 'pyLoad', version: found };
    },
  },
  client,
});
