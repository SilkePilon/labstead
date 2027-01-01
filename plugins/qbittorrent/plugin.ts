import { HostError } from '@labstead/sdk';
import type { Row } from '../_arr/api.ts';
import { type Any, type Client, defineClient, type Ids, type Job, ratioOf, sortOf } from '../_downloads/client.ts';

const MOST = 100;
const ENDLESS = 8_640_000;
const USUAL_PORT = 'localhost:8080';
const api = (path: string) => `/api/v2/${path}`;

const states: Record<string, Job['state']> = {
  error: 'failed',
  missingFiles: 'failed',
  queuedDL: 'scheduled',
  stoppedDL: 'stopped',
  pausedDL: 'stopped',
};
const problems: Record<string, string> = {
  error: 'Error while reading or writing files',
  missingFiles: 'Files missing',
};
const isDone = (state: string) => /UP$|^uploading$/.test(state);

const jobOf = (row: Row): Job => {
  const waiting = /DL$/.test(row.state) && /^(stalled|meta|forcedMeta)/.test(row.state);
  const active = Math.max(Number(row.last_activity ?? 0), Number(row.added_on ?? 0)) * 1000;
  return {
    id: String(row.hash),
    name: String(row.name),
    state: isDone(row.state) ? 'succeeded' : (states[row.state] ?? 'running'),
    type: sortOf([row.category, row.tags].filter(Boolean).join(' ')),
    note: isDone(row.state) ? ratioOf(row.ratio) : row.category || undefined,
    progress: Number(row.progress ?? 0) * 100,
    size: row.size > 0 ? row.size : undefined,
    speed: isDone(row.state) ? undefined : Number(row.dlspeed ?? 0),
    timeLeft: row.eta > 0 && row.eta < ENDLESS ? row.eta * 1000 : undefined,
    addedAt: row.added_on > 0 ? row.added_on * 1000 : undefined,
    doneAt: row.completion_on > 0 ? row.completion_on * 1000 : undefined,
    problem: problems[row.state],
    seeders: waiting ? Math.max(0, row.num_seeds ?? 0) : undefined,
    idleSince: active || undefined,
  };
};

async function readServer(lab: Any): Promise<Row> {
  const answer = await lab.fetch(api('sync/maindata'), { query: { rid: 0 } });
  if (!answer.ok) throw new HostError(answer.status === 403 ? 'login' : 'answer');
  const decoder = new TextDecoder();
  let text = '';
  for await (const chunk of answer.chunks()) {
    text += decoder.decode(chunk, { stream: true });
    const [, found] = /"server_state":(\{[^{}]*\})/.exec(text) ?? [];
    if (found) return JSON.parse(found) as Row;
  }
  throw new HostError('answer');
}

const change = (lab: Any, path: string, form: Record<string, string>) =>
  lab.fetch(api(path), { method: 'POST', form }).then((answer) => {
    if (answer.ok) return true;
    if (answer.status === 404) return false;
    throw new HostError(answer.status === 403 || answer.status === 401 ? 'login' : 'service');
  });
const textOf = (ids: Ids) => (ids === 'all' ? 'all' : ids.join('|'));
const either = async (lab: Any, words: [string, string], ids: Ids) => {
  for (const word of words) if (await change(lab, `torrents/${word}`, { hashes: textOf(ids) })) return;
  throw new Error('This version of qBittorrent cannot do that');
};

const client: Client = {
  list: async (lab) => {
    const read = (query: Record<string, string | number | boolean>) => lab.get<Row[]>(api('torrents/info'), { query });
    const [open, done] = await Promise.all([
      read({ sort: 'progress', limit: MOST }),
      read({ filter: 'completed', sort: 'completion_on', reverse: true, limit: 20 }),
    ]);
    return [...new Map([...open, ...done].map((row) => [row.hash, jobOf(row)])).values()];
  },
  space: async (lab) => {
    const [server, path] = await Promise.all([readServer(lab), lab.get<string>(api('app/defaultSavePath'))]);
    return {
      path: typeof path === 'string' && path ? path : undefined,
      free: Number(server.free_space_on_disk) || undefined,
      limit: Number(server.dl_rate_limit) || undefined,
      stats: [{ id: 'ratio', name: 'Ratio', value: Number(server.global_ratio) || 0 }],
    };
  },
  pause: (lab, ids) => either(lab, ['stop', 'pause'], ids),
  resume: (lab, ids) => either(lab, ['start', 'resume'], ids),
  remove: (lab, ids, files) =>
    change(lab, 'torrents/delete', { hashes: textOf(ids), deleteFiles: files ? 'true' : 'false' }),
  limit: async (lab, { download = 0, upload = 0 }) => {
    await change(lab, 'transfer/setDownloadLimit', { limit: String(Math.round(download)) });
    await change(lab, 'transfer/setUploadLimit', { limit: String(Math.round(upload)) });
  },
  slow: async (lab, on) => {
    const now = Number(await lab.get(api('transfer/speedLimitsMode')));
    if (Boolean(now) !== on) await change(lab, 'transfer/toggleSpeedLimitsMode', {});
  },
};

async function signIn(lab: Any) {
  for (const host of ['', USUAL_PORT]) {
    const headers: Record<string, string> = host ? { Host: host } : {};
    const seen = await lab.fetch(api('app/version'), { headers });
    if (seen.ok) return { headers };
    if (seen.status === 401 && !host) continue;
    await lab
      .fetch(api('auth/login'), {
        method: 'POST',
        headers,
        form: { username: lab.config.user || 'admin', password: lab.secret('password') },
      })
      .catch(() => undefined);
    return { headers };
  }
  return {};
}

export default defineClient({
  id: 'qbittorrent',
  name: 'qBittorrent',
  what: 'Downloads, speed and ratio',
  popular: 81,
  about: 'Shows torrents with their progress and problems, pauses and removes them, and slows them down.',
  finds: {
    images: [
      'lscr.io/linuxserver/qbittorrent',
      'linuxserver/qbittorrent',
      'ghcr.io/linuxserver/qbittorrent',
      'qbittorrentofficial/qbittorrent-nox',
      'ghcr.io/qbittorrent/docker-qbittorrent-nox',
      'ghcr.io/home-operations/qbittorrent',
      'ghcr.io/hotio/qbittorrent',
      'binhex/arch-qbittorrentvpn',
      'ghcr.io/binhex/arch-qbittorrentvpn',
      'dyonr/qbittorrentvpn',
      'markusmcnugen/qbittorrentvpn',
    ],
    charts: ['qbittorrent'],
    port: 8080,
    probe: { path: '/', contains: '<title>qBittorrent' },
    unlock: [
      { field: 'key', file: '/config/qBittorrent/qBittorrent.conf', pattern: '^WebUI\\\\APIKey=(\\S+)' },
      { field: 'user', file: '/config/qBittorrent/qBittorrent.conf', pattern: '^WebUI\\\\Username=(\\S+)' },
    ],
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8080' },
      user: { type: 'text', label: 'Username', default: 'admin' },
      password: { type: 'secret', label: 'Password', optional: true },
      key: {
        type: 'secret',
        label: 'API key',
        optional: true,
        what: 'Instead of the password, in version 5.2 and later',
      },
    },
    headers: { Authorization: 'Bearer {key}' },
    cookies: true,
    guide: {
      get: 'Set up access',
      steps: [
        'Open *Tools*, *Options*, *Web UI*',
        'Set a *Username* and *Password* under *Authentication*, and save',
        'The first password is random. It is in the log of the container',
      ],
      access: 'Everything in qBittorrent',
      why: 'qBittorrent has one account, and it allows everything',
      wide: true,
      open: { label: 'Open app', path: '/' },
      docs: 'https://github.com/qbittorrent/qBittorrent/wiki/WebUI-API-(qBittorrent-5.0)',
    },
    session: signIn,
    test: async (lab: Any) => {
      const version = await lab.get<string>(api('app/version')).catch((error: unknown) => {
        if (error instanceof HostError && error.code === 'denied') throw new HostError('login');
        if (error instanceof HostError && error.code === 'missing')
          throw new Error('There is no qBittorrent with API 2 here. Version 4.1 or later is needed');
        throw error;
      });
      if (typeof version !== 'string' || !/^v?\d+\./.test(version))
        throw new Error('There is no qBittorrent at this address');
      return { name: 'qBittorrent', version: version.replace(/^v/, '') };
    },
  },
  client,
});
