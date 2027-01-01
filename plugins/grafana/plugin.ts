import { app, check, definePlugin, HttpError, issue, stat } from '@labstead/sdk';
import { muteAlert, openAlerts, unmuteAlert } from '../_alerts/manager.ts';
import type { Any } from '../_media/api.ts';
import { serviceState } from '../_service/state.ts';
import { managerOf } from './src/alerts.ts';
import { collectDashboards, collectSources } from './src/collect.ts';
import { dashboard } from './src/dashboard.ts';

interface Health {
  version?: string;
  database?: string;
}
const about = { id: 'grafana', name: 'Grafana', logo: 'grafana', category: 'Metrics', about: 'Charts and alerts' };
const starPath = (id: string) => `/api/user/stars/dashboard/uid/${encodeURIComponent(id)}`;
const isOk = ({ database }: Health) => database === 'ok';

const readRights = (lab: Any) =>
  lab.get<Record<string, boolean>>('/api/access-control/user/actions').catch((error: unknown) => {
    if (error instanceof HttpError && error.status === 404) return undefined;
    throw error;
  });

async function readApp(lab: Any) {
  return serviceState(lab, about, async () => {
    const health = await lab.get<Health>('/api/health');
    return {
      version: health.version,
      ...(!isOk(health) && { state: 'down', problem: 'Its database does not answer' }),
    };
  });
}

export default definePlugin({
  id: 'grafana',
  name: 'Grafana',
  what: 'Alerts, dashboards and failing data sources',
  about: 'Shows firing alerts under "Needs attention", data sources that fail, and links to dashboards.',
  group: 'Metrics',
  popular: 71,
  logo: 'grafana',
  provides: { app, issue, check, stat, dashboard },
  finds: {
    images: ['grafana/grafana', 'grafana/grafana-oss', 'grafana/grafana-enterprise', 'bitnami/grafana'],
    charts: ['grafana'],
    port: 3000,
    probe: { path: '/login', contains: '<title>Grafana</title>' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:3000' },
      token: { type: 'secret', label: 'Service account token' },
    },
    headers: { Authorization: 'Bearer {token}' },
    guide: {
      get: 'Create token',
      steps: [
        'Open *Administration*, *Users and access*, then *Service accounts*',
        'Select *Add service account* and give it the role *Viewer*',
        'Select *Add service account token*, then *Generate token*, and copy it',
      ],
      access: 'Read only. The role Editor can also mute alerts',
      open: { label: 'Open accounts', path: '/org/serviceaccounts' },
      docs: 'https://grafana.com/docs/grafana/latest/administration/service-accounts/',
    },
    test: async (lab) => {
      const [health, may] = await Promise.all([lab.get<Health>('/api/health'), readRights(lab)]);
      if (!health?.version) throw new Error('There is no Grafana at this address');
      return { version: health.version, cannot: !may || may['alert.instances:create'] ? [] : ['mute', 'unmute'] };
    },
  },
  collect: {
    state: { every: '1m', gives: ['app'], run: async (lab) => ({ app: await readApp(lab) }) },
    alerts: {
      every: '30s',
      gives: ['issue'],
      run: async (lab) => ({
        issue: (await openAlerts(lab, managerOf(lab))).map((one) => ({ ...one, app: 'grafana' })),
      }),
    },
    sources: { every: '5m', gives: ['check', 'stat'], run: collectSources },
    dashboards: { every: '15m', gives: ['dashboard', 'stat'], run: collectDashboards },
  },
  actions: {
    mute: {
      on: 'issue',
      run: async (lab, { item, input }) => {
        await muteAlert(lab, managerOf(lab), item.id, input.time);
        lab.refresh('alerts');
      },
    },
    unmute: {
      on: 'issue',
      run: async (lab, { item }) => {
        await unmuteAlert(lab, managerOf(lab), item.id);
        lab.refresh('alerts');
      },
    },
    star: {
      on: 'dashboard',
      run: async (lab, { item }) => {
        await lab.post(starPath(item.id));
        lab.refresh('dashboards');
      },
    },
    unstar: {
      on: 'dashboard',
      run: async (lab, { item }) => {
        await lab.delete(starPath(item.id));
        lab.refresh('dashboards');
      },
    },
  },
  widgets: [
    {
      id: 'starred',
      what: 'Starred dashboards of Grafana, each with its link',
      title: 'Dashboards',
      reads: 'dashboard.folder',
      shows: ['list'],
      filter: 'starred is true',
      size: 'medium',
    },
  ],
});
