import { HostError } from '@labstead/sdk';
import { type Row, spanOf, timeOf } from '../_arr/api.ts';
import { type Any, type Client, defineClient, type Job } from '../_downloads/client.ts';

const API = '/api/v0';
const MARK = '|';
const ended = (state: string) => state.startsWith('Completed');
const failed = (state: string) => ended(state) && !/Succeeded|Cancelled/.test(state);
const sum = (files: Row[], key: string) => files.reduce((total, file) => total + Number(file[key] ?? 0), 0);

interface Folder {
  user: string;
  directory: string;
  files: Row[];
}
const readFolders = async (lab: Any): Promise<Folder[]> => {
  const users = await lab.get<Row[] | string>(`${API}/transfers/downloads`);
  if (!Array.isArray(users)) throw new Error('There is no slskd at this address');
  return users.flatMap(({ username, directories = [] }) =>
    (directories as Row[]).map(({ directory, files = [] }) => ({ user: username, directory, files })),
  );
};
const idOf = ({ user, directory }: Folder) => `${user}${MARK}${directory}`;
const problemOf = (file: Row) => {
  const [, why = 'failed'] = String(file.state).split(', ');
  const words: Record<string, string> = {
    TimedOut: 'No answer in time',
    Rejected: 'Refused by the other user',
    Errored: 'Transfer failed',
    Aborted: 'Transfer stopped',
  };
  return file.exception ? String(file.exception).split('\n', 1)[0]!.slice(0, 160) : (words[why] ?? 'Transfer failed');
};

const jobOf = (folder: Folder): Job | undefined => {
  const files = folder.files.filter(({ state }) => !/Cancelled/.test(String(state)));
  if (!files.length) return undefined;
  const [broken] = files.filter(({ state }) => failed(String(state)));
  const active = files.filter(({ state }) => /^(InProgress|Initializing)/.test(String(state)));
  const waits = files.some(({ state }) => !ended(String(state)));
  const state = active.length ? 'running' : waits ? 'scheduled' : broken ? 'failed' : 'succeeded';
  const size = sum(files, 'size');
  const done = sum(files, 'bytesTransferred');
  const speed = sum(active, 'averageSpeed');
  const times = (key: string) => files.map((file) => timeOf(file[key])).filter((time) => time !== undefined);
  return {
    id: idOf(folder),
    name: String(folder.directory).split(/[\\/]/).filter(Boolean).at(-1) ?? folder.directory,
    state,
    type: 'music',
    note: `${files.length} ${files.length === 1 ? 'file' : 'files'} from ${folder.user}`,
    progress: size > 0 ? (done / size) * 100 : 0,
    size: size || undefined,
    speed: active.length ? speed : undefined,
    timeLeft: speed > 0 ? ((size - done) / speed) * 1000 : spanOf(active[0]?.remainingTime),
    addedAt:
      Math.min(...times('requestedAt'), Number.POSITIVE_INFINITY) < Number.POSITIVE_INFINITY
        ? Math.min(...times('requestedAt'))
        : undefined,
    doneAt: waits ? undefined : Math.max(0, ...times('endedAt')) || undefined,
    problem: state === 'failed' ? problemOf(broken!) : undefined,
  };
};

const folderOf = async (lab: Any, id: string): Promise<Folder> => {
  const folder = (await readFolders(lab)).find((one) => idOf(one) === id);
  if (!folder) throw new Error('This download is no longer there');
  return folder;
};
const at = (user: string) => `${API}/transfers/downloads/${encodeURIComponent(user)}`;

const client: Client = {
  list: async (lab) => (await readFolders(lab)).flatMap((folder) => jobOf(folder) ?? []),
  retry: async (lab, id) => {
    const { user, files } = await folderOf(lab, id);
    const open = files.filter(({ state }) => failed(String(state)));
    await lab.post(
      at(user),
      open.map(({ filename, size }) => ({ filename, size })),
    );
  },
  remove: async (lab, ids) => {
    for (const id of ids) {
      const { user, files } = await folderOf(lab, id);
      for (const file of files)
        await lab.delete(`${at(user)}/${file.id}`, { query: { remove: true } }).catch((error: unknown) => {
          if (!(error instanceof HostError) || error.code !== 'missing') throw error;
        });
    }
  },
};

export default defineClient({
  id: 'slskd',
  name: 'slskd',
  what: 'Soulseek downloads',
  popular: 48,
  about: 'Shows downloads from Soulseek per folder with their progress and errors, and retries and removes them.',
  page: '/downloads',
  finds: {
    images: ['slskd/slskd', 'ghcr.io/slskd/slskd', 'ghcr.io/hotio/slskd'],
    charts: ['slskd'],
    port: 5030,
    probe: { path: '/', contains: '<title>slskd' },
    unlock: [
      { field: 'key', env: 'SLSKD_API_KEY' },
      { field: 'key', file: '/app/slskd.yml', pattern: '^\\s+key:\\s*[\'"]?([^\\s\'"#]{16,})' },
    ],
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:5030' },
      key: { type: 'secret', label: 'API key' },
    },
    headers: { 'X-API-Key': '{key}' },
    guide: {
      get: 'Create API key',
      steps: [
        'Make a key of 16 to 255 characters',
        'Set it as the variable *SLSKD_API_KEY*, or in *slskd.yml* under *web*',
        'Use the role *readwrite*, then start slskd again',
      ],
      access: 'Downloads and searches',
      docs: 'https://github.com/slskd/slskd/blob/master/docs/config.md',
    },
    test: async (lab: Any) => {
      const found = await lab.get<Row | string>(`${API}/application`);
      if (!found || typeof found !== 'object' || !found.version) throw new Error('There is no slskd at this address');
      const online = Boolean(found.server?.isLoggedIn);
      return {
        name: 'slskd',
        version: String(found.version.current ?? '').replace(/\.0$/, ''),
        about: online ? undefined : 'Not signed in to Soulseek',
      };
    },
  },
  client,
});
