import { definePlugin, event, flag, HttpError, issue, machine, rows, stat, text, ups } from '@labstead/sdk';
import type { Any } from '../_media/api.ts';
import { ask, askRange } from './src/api.ts';
import { collectMachines, machineHistory } from './src/machines.ts';
import { collectQueries, queryHistory } from './src/own.ts';
import { collectTargets } from './src/targets.ts';
import { collectUps, upsHistory } from './src/ups.ts';

interface Build {
  data?: { version?: string; application?: string };
}
const readBuild = (lab: Any) =>
  lab.get<Build>('/api/v1/status/buildinfo').then(
    (answer) => answer?.data,
    (error: unknown) => {
      if (error instanceof HttpError && error.status === 404) return undefined;
      throw error;
    },
  );

const VICTORIA_SAYS = '2.24.0';
async function readVictoria(lab: Any): Promise<{ name: string; version?: string } | undefined> {
  const page = await lab.get<string>('/metrics', { ok: [401, 403, 404] });
  const found = /^vm_app_version\{.*?short_version="v?([^"]*)"/m.exec(String(page));
  return found ? { name: 'VictoriaMetrics', ...(found[1] && { version: found[1] }) } : undefined;
}

export default definePlugin({
  id: 'prometheus',
  name: 'Prometheus',
  what: 'Machines, UPSes, targets and own queries',
  about:
    'Shows machines with a node exporter, UPSes with a NUT or apcupsd exporter, targets that are down, and the result of own queries. Works with VictoriaMetrics, Thanos and Mimir too.',
  group: 'Metrics',
  popular: 58,
  logo: 'prometheus',
  provides: { machine, issue, stat, ups, event },
  rank: { machine: 12, ups: -10 },
  finds: [
    {
      images: ['prom/prometheus', 'prometheus/prometheus', 'bitnami/prometheus'],
      charts: ['prometheus', 'kube-prometheus-stack'],
      port: 9090,
      probe: { path: '/-/healthy', contains: 'Prometheus Server is Healthy' },
    },
    {
      images: ['victoriametrics/victoria-metrics'],
      charts: ['victoria-metrics-single'],
      port: 8428,
      probe: { path: '/', contains: 'Single-node VictoriaMetrics' },
    },
  ],
  connect: {
    fields: {
      address: {
        type: 'address',
        label: 'Address',
        example: 'http://192.0.2.10:9090',
        what: 'With the path in front of /api/v1, such as /prometheus for Mimir',
      },
      user: { type: 'text', label: 'User', optional: true },
      password: { type: 'secret', label: 'Password', optional: true },
      tenant: { type: 'text', label: 'Tenant', optional: true, what: 'Only for Mimir with several tenants' },
    },
    basic: { user: '{user}', password: '{password}' },
    headers: { 'X-Scope-OrgID': '{tenant}' },
    guide: {
      get: 'About the password',
      steps: [
        'Leave it empty when the page of Prometheus opens without a login',
        'Otherwise use the user and password of *basic_auth_users* or of the proxy',
      ],
      access: 'Read only',
      docs: 'https://prometheus.io/docs/guides/basic-auth/',
    },
    test: async (lab) => {
      const [build] = [await readBuild(lab), await ask(lab, 'vector(1)')];
      const victoria = build?.version === VICTORIA_SAYS ? await readVictoria(lab) : undefined;
      if (victoria) return victoria;
      return {
        ...(build?.application && { name: build.application }),
        ...(build?.version && { version: build.version }),
      };
    },
  },
  settings: {
    targets: flag({ default: true, label: 'Targets that are down', what: 'Shows them under "Needs attention"' }),
    queries: rows(
      {
        name: text({ example: 'Solar power' }),
        query: text({ example: 'sum(solar_power_watts)' }),
        unit: text({ optional: true, example: 'W' }),
      },
      { optional: true, label: 'Own queries' },
    ),
  },
  collect: {
    machines: { every: '30s', gives: ['machine'], run: collectMachines },
    ups: { every: '30s', gives: ['ups', 'issue', 'event'], run: collectUps },
    targets: { every: '1m', gives: ['issue', 'stat'], run: collectTargets },
    queries: { every: '1m', gives: ['stat', 'issue'], run: collectQueries },
  },
  history: {
    on: ['machine', 'ups', 'stat'],
    read: (lab, { item, ...asked }) =>
      item.kind === 'machine'
        ? machineHistory(lab, item, asked)
        : item.kind === 'ups'
          ? upsHistory(lab, item, asked)
          : queryHistory(lab, item, asked),
  },
  metrics: {
    query: async (lab, { query, ...range }) =>
      (await askRange(lab, query, range)).map(({ labels: { __name__: name = query, ...labels }, points }) => ({
        name,
        labels,
        points,
      })),
  },
});
