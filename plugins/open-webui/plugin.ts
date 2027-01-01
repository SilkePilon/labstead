import { app, type Draft, definePlugin, HttpError, stat } from '@labstead/sdk';
import { type Any, pageAt } from '../_media/api.ts';
import { limit } from '../_models/define.ts';
import { nameOf, offered } from '../_models/home.ts';
import { serviceState } from '../_service/state.ts';

type Stat = Draft<typeof stat>;
const about = { id: 'open-webui', name: 'Open WebUI', logo: 'open-webui', about: 'Chats with models' };

const isRefused = (error: unknown) => error instanceof HttpError && (error.status === 401 || error.status === 403);
const ifAdmin = <T>(asked: Promise<T>): Promise<T | undefined> =>
  asked.catch((error: unknown) => {
    if (isRefused(error)) return undefined;
    throw error;
  });

const readVersion = async (lab: Any) => (await lab.get<{ version?: string }>('/api/version')).version;

interface Model {
  id: string;
  name?: string;
  arena?: boolean;
  pipe?: unknown;
  connection_type?: string;
  owned_by?: string;
}
const isHome = ({ connection_type: type, owned_by: by }: Model) => (type ? type === 'local' : by === 'ollama');

async function readModels(lab: Any): Promise<Model[]> {
  const { data } = await lab.get<{ data?: Model[] }>('/api/models');
  if (!Array.isArray(data)) throw new Error('There is no Open WebUI at this address');
  return data;
}

const countUsers = (lab: Any, role?: string) =>
  ifAdmin(lab.get<{ total: number }>('/api/v1/users/', { query: { page: 1, role } })).then((answer) => answer?.total);

async function collectStats(lab: Any): Promise<{ stat: Stat[] }> {
  const models = await readModels(lab);
  const [users, waiting, usage] = await Promise.all([
    countUsers(lab),
    countUsers(lab, 'pending'),
    ifAdmin(lab.get<{ user_count: number }>('/api/usage')),
  ]);
  const people = pageAt(lab, '/admin/users');
  const numbers: [id: string, name: string, value: number | undefined, unit: string, link: string][] = [
    ['users', 'Users', users, 'users', people],
    ['models', 'Models', models.length, 'models', pageAt(lab, '/')],
    ['active', 'Active users', usage?.user_count, 'users', people],
    ['waiting', 'Users waiting for approval', waiting, 'users', people],
  ];
  return {
    stat: numbers.flatMap(([id, name, value, unit, link], order) =>
      value === undefined ? [] : [{ id, name, value, unit, order, link, app: about.id }],
    ),
  };
}

export default definePlugin({
  id: 'open-webui',
  name: 'Open WebUI',
  what: 'Users, models and version',
  about: 'Shows if Open WebUI answers, how many models and users it has, and who waits for approval.',
  group: 'Other',
  logo: 'open-webui',
  popular: 12,
  provides: { app, stat },
  finds: {
    images: ['open-webui/open-webui'],
    charts: ['open-webui'],
    port: 8080,
    probe: { path: '/api/config', contains: '"default_locale"' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:3000' },
      key: { type: 'secret', label: 'API key' },
    },
    headers: { Authorization: 'Bearer {key}' },
    guide: {
      get: 'Create API key',
      steps: [
        'Open *Admin Panel*, *Settings*, *Authentication* and turn on *API Keys*',
        'Open *Settings*, then *Account*, and create an *API Key*',
        'Use the account of an admin to see the number of users',
      ],
      access: 'Everything the account can do',
      wide: true,
      why: 'A key has the rights of its account. Only the addresses it may use can be limited',
      docs: 'https://docs.openwebui.com/reference/api/',
    },
    test: async (lab) => {
      const [version, models] = [await readVersion(lab), await readModels(lab)];
      return {
        ...(version && { version }),
        about: `${models.length} ${models.length === 1 ? 'model' : 'models'}`,
      };
    },
  },
  collect: {
    state: {
      every: '1m',
      gives: ['app'],
      run: async (lab) => ({
        app: await serviceState(lab, about, async () => ({ version: await readVersion(lab) })),
      }),
    },
    numbers: { every: '10m', gives: ['stat'], run: collectStats },
  },
  settings: { limit },
  assistant: {
    api: 'openai-compatible',
    address: '{address}/api/v1',
    models: 'list',
    paid: true,
    list: async (lab) =>
      offered(
        (await readModels(lab))
          .filter(({ arena, pipe }) => !arena && !pipe)
          .sort((a, b) => Number(isHome(b)) - Number(isHome(a)))
          .map((model) => ({
            id: model.id,
            name: model.name ?? nameOf(model.id),
            ...(isHome(model) ? { price: { input: 0, output: 0 } } : {}),
          })),
      ),
  },
});
