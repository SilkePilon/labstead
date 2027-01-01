import { app, definePlugin, HttpError, stat, workflow } from '@labstead/sdk';
import { type Any, HOUR } from '../_media/api.ts';
import { serviceState } from '../_service/state.ts';
import { collectWeek, collectWorkflows, forgetList, readPage, retryLast, stopRuns } from './src/workflows.ts';

const about = { id: 'n8n', name: 'n8n', logo: 'n8n', about: 'Automations' };
const scopes: Record<string, string> = {
  enable: 'workflow:activate',
  disable: 'workflow:deactivate',
  retry: 'execution:retry',
  stop: 'execution:stop',
};

let told: { at: number; version?: string } | undefined;

async function readVersion(lab: Any): Promise<string | undefined> {
  if (told && Date.now() - told.at < HOUR) return told.version;
  const page = await lab.get<string>('/');
  const packed = /n8n:config:sentry" content="([A-Za-z0-9+/=]+)"/.exec(String(page))?.[1];
  const version = packed ? /n8n@(\d[\w.-]*)/.exec(atob(packed))?.[1] : undefined;
  told = { at: Date.now(), ...(version && { version }) };
  return version;
}

const readScopes = (lab: Any): Promise<string[] | undefined> =>
  lab.get<{ data?: { scopes?: string[] } }>('/api/v1/discover').then(
    ({ data }) => data?.scopes,
    (error: unknown) => {
      if (error instanceof HttpError && error.status === 404) return undefined;
      throw error;
    },
  );

const pathOf = (id: string) => `/api/v1/workflows/${encodeURIComponent(id)}`;

async function turn(lab: Any, id: string, way: 'activate' | 'deactivate') {
  await lab.post(`${pathOf(id)}/${way}`, {});
  forgetList();
  lab.refresh('workflows');
}

export default definePlugin({
  id: 'n8n',
  name: 'n8n',
  what: 'Automations with their last runs',
  about: 'Shows workflows with their last runs and failures, turns them on and off, and retries a failed run.',
  group: 'Other',
  popular: 68,
  logo: 'n8n',
  provides: { app, workflow, stat },
  finds: {
    images: ['n8nio/n8n', 'n8n-io/n8n'],
    charts: ['n8n'],
    port: 5678,
    probe: { path: '/', contains: '<title>n8n.io - Workflow Automation</title>' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:5678' },
      key: { type: 'secret', label: 'API key' },
    },
    headers: { 'X-N8N-API-KEY': '{key}' },
    guide: {
      get: 'Create API key',
      steps: [
        'Open *Settings*, then *n8n API*, and select *Create API key*',
        'Choose the scopes *workflow:list* and *execution:list*',
        'For the buttons add *workflow:activate*, *workflow:deactivate*',
        'Also *execution:retry* and *execution:stop*. Then copy the key',
      ],
      access: 'Names and runs, and what the scopes allow',
      open: { label: 'Open n8n API', path: '/settings/api' },
      docs: 'https://docs.n8n.io/api/authentication/',
    },
    test: async (lab) => {
      await readPage(lab, 1);
      const [given, version] = await Promise.all([readScopes(lab), readVersion(lab)]);
      const cannot = given
        ? Object.entries(scopes).flatMap(([action, scope]) => (given.includes(scope) ? [] : [action]))
        : [];
      return { ...(version && { version }), cannot };
    },
  },
  collect: {
    state: {
      every: '1m',
      gives: ['app'],
      run: async (lab) => ({
        app: await serviceState(lab, about, async () => {
          await lab.get('/healthz');
          return { version: await readVersion(lab) };
        }),
      }),
    },
    workflows: { every: '1m', gives: ['workflow'], run: collectWorkflows },
    week: { every: '1h', gives: ['stat'], run: collectWeek },
  },
  actions: {
    enable: { on: 'workflow', run: (lab, { item }) => turn(lab, item.id, 'activate') },
    disable: { on: 'workflow', run: (lab, { item }) => turn(lab, item.id, 'deactivate') },
    stop: {
      on: 'workflow',
      run: async (lab, { item }) => {
        await stopRuns(lab, item.id);
        lab.refresh('workflows');
      },
    },
    retry: {
      name: 'Retry run',
      icon: 'sync',
      on: 'workflow',
      permission: 'jobs',
      what: 'Runs the last failed run again, with the same data.',
      busy: 'Starting…',
      done: 'Started',
      run: async (lab, { item }) => {
        await retryLast(lab, item.id);
        lab.refresh('workflows');
      },
    },
  },
});
