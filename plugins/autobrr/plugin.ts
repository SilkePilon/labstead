import { type Draft, definePlugin, event, HostError, issue, stat, workflow } from '@labstead/sdk';
import { type Any, many, pageAt, type Row, timeOf } from '../_arr/api.ts';
import { sinceOf } from '../_arr/health.ts';

const IRC = 'irc-';
const MOST_EVENTS = 30;
const read = async <T>(lab: Any, path: string, query?: Record<string, string | number>): Promise<T> => {
  const answer = await lab.get<T | string | null>(`/api/${path}`, query ? { query } : {});
  if (typeof answer === 'string') throw new HostError('answer');
  return answer as T;
};

const isDenied = (error: unknown) => error instanceof HostError && error.code === 'denied';
const allowed = async <T>(lab: Any, path: string, empty: T, query?: Record<string, string | number>): Promise<T> =>
  read<T>(lab, path, query).catch((error: unknown) => {
    if (isDenied(error)) return empty;
    throw error;
  });

async function collectFilters(lab: Any): Promise<Draft<typeof workflow>[]> {
  const filters = (await allowed<Row[] | null>(lab, 'filters', [])) ?? [];
  return filters.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    link: pageAt(lab, `/filters/${row.id}`),
    state: 'scheduled',
    enabled: Boolean(row.enabled),
    about: row.actions_count ? many(Number(row.actions_enabled_count ?? row.actions_count), 'action') : 'No actions',
    problem: row.enabled && row.actions_count === 0 ? 'The filter has no actions' : undefined,
    cannot: [row.enabled ? 'enable' : 'disable', 'run', 'stop'],
  }));
}

const faultOf = ({ connected, connection_errors: errors, channels }: Row): string => {
  const [error] = (errors as string[] | null) ?? [];
  if (!connected) return error ? String(error) : 'Not connected';
  const silent = ((channels as Row[] | null) ?? []).filter((one) => one.enabled && !one.monitoring);
  return silent.length ? `Not in ${silent.map(({ name }) => name).join(', ')}` : 'No announcements';
};
async function collectNetworks(lab: Any): Promise<Draft<typeof issue>[]> {
  const networks = (await allowed<Row[] | null>(lab, 'irc', [])) ?? [];
  const broken = networks.filter(({ enabled, healthy }) => enabled && !healthy);
  const since = await sinceOf(
    lab,
    broken.map(({ id }) => `${IRC}${id}`),
  );
  return broken.map((row) => ({
    id: `${IRC}${row.id}`,
    name: `autobrr: ${row.name} ${row.connected ? 'is not working' : 'is not connected'}`,
    why: faultOf(row).slice(0, 200),
    link: pageAt(lab, '/settings/irc'),
    level: 'look',
    since: since[`${IRC}${row.id}`]!,
  }));
}

async function collectReleases(lab: Any) {
  const [counts, recent] = await Promise.all([
    allowed<Row>(lab, 'release/stats', {}),
    allowed<{ data: Row[] | null }>(lab, 'release', { data: [] }, { limit: MOST_EVENTS, push_status: 'PUSH_APPROVED' }),
  ]);
  const number = (id: string, name: string, value: unknown, order: number): Draft<typeof stat> => ({
    id,
    name,
    value: Number(value ?? 0),
    unit: 'releases',
    order,
  });
  return {
    stat: [
      number('added', 'Added releases', counts.push_approved_count, 1),
      number('matched', 'Matched releases', counts.filtered_count, 2),
      number('failed', 'Failed releases', counts.push_error_count, 3),
    ],
    event: (recent.data ?? []).flatMap((row): Draft<typeof event>[] => {
      const at = timeOf(row.timestamp);
      if (!at) return [];
      return [
        {
          id: String(row.id),
          name: String(row.name),
          link: pageAt(lab, '/releases'),
          at,
          type: 'other',
          reason: row.filter ? `Added by the filter ${row.filter}` : 'Added',
          level: 'info',
        },
      ];
    }),
  };
}

const enable = async (lab: Any, id: string, enabled: boolean) => {
  await lab.put(`/api/filters/${id}/enabled`, { enabled });
  lab.refresh('filters');
};

export default definePlugin({
  id: 'autobrr',
  name: 'autobrr',
  what: 'Filters and added releases',
  about: 'Shows filters, added releases and announcement channels that do not work, and switches filters on and off.',
  group: 'Media',
  popular: 44,
  logo: 'autobrr',
  provides: { workflow, issue, stat, event },
  finds: {
    images: ['ghcr.io/autobrr/autobrr', 'ghcr.io/hotio/autobrr'],
    charts: ['autobrr'],
    port: 7474,
    probe: { path: '/', contains: '<title>autobrr' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:7474' },
      key: { type: 'secret', label: 'API key' },
    },
    headers: { 'X-API-Token': '{key}' },
    guide: {
      get: 'Create API key',
      steps: [
        'Open *Settings*, then *API keys*',
        'Choose *Add new* and enter a name',
        'Set *Releases* to *Read-only*, *Filters* and *IRC* to *Read and write*',
        'Copy the key. It is only shown once',
      ],
      access: 'Filters, releases and channels',
      open: { label: 'Open API keys', path: '/settings/api' },
      docs: 'https://autobrr.com/api',
    },
    test: async (lab) => {
      const config = await read<Row>(lab, 'config').catch((error: unknown) => {
        if (isDenied(error)) return {} as Row;
        if (error instanceof HostError && ['missing', 'answer'].includes(error.code))
          throw new Error('There is no autobrr at this address');
        throw error;
      });
      const may = (path: string) =>
        read(lab, path).then(
          () => true,
          (error: unknown) => {
            if (isDenied(error)) return false;
            throw error;
          },
        );
      const [filters, irc] = await Promise.all([may('filters'), may('irc')]);
      return {
        name: 'autobrr',
        version: config.version ? String(config.version).replace(/^v/, '') : undefined,
        cannot: [...(filters ? [] : ['enable', 'disable']), ...(irc ? [] : ['reconnect'])],
      };
    },
  },
  collect: {
    filters: { every: '5m', gives: ['workflow'], run: async (lab) => ({ workflow: await collectFilters(lab) }) },
    networks: { every: '2m', gives: ['issue'], run: async (lab) => ({ issue: await collectNetworks(lab) }) },
    releases: { every: '5m', gives: ['stat', 'event'], run: collectReleases },
  },
  actions: {
    enable: { on: 'workflow', run: (lab, { item }) => enable(lab, item.id, true) },
    disable: { on: 'workflow', run: (lab, { item }) => enable(lab, item.id, false) },
    reconnect: {
      on: 'issue',
      name: 'Reconnect',
      icon: 'sync',
      permission: 'requests',
      busy: 'Connecting…',
      done: 'Connected again',
      run: async (lab, { item }) => {
        await lab.post(`/api/irc/network/${item.id.slice(IRC.length)}/restart`);
        await lab.sleep('3s');
        lab.refresh('networks');
      },
    },
  },
});
