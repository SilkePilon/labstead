import { definePlugin, HostError, issue } from '@labstead/sdk';
import { type Manager, muteAlert, openAlerts, unmuteAlert } from '../_alerts/manager.ts';
import type { Any } from '../_notify/message.ts';
import { openReceived, receive } from './src/received.ts';

const hasServer = (lab: Any) => Boolean(lab.config.address);
const managerOf = ({ config }: Any): Manager => {
  const address = String(config.address).replace(/\/+$/, '');
  const page = `${/^https?:\/\//.test(address) ? '' : 'http://'}${address}/#/alerts`;
  return { name: 'Alertmanager', path: '', linkOf: () => page };
};
const serverOf = (lab: Any): Manager => {
  if (!hasServer(lab)) throw new Error('This needs the address of Alertmanager');
  return managerOf(lab);
};

async function shownByGrafana(lab: Any): Promise<Set<string>> {
  const issues = await lab.items(issue);
  return new Set(issues.flatMap(({ from }) => from.filter(({ plugin }) => plugin === 'grafana').map(({ id }) => id)));
}

async function collect(lab: Any) {
  const [asked, received, elsewhere] = await Promise.all([
    hasServer(lab) ? openAlerts(lab, managerOf(lab)) : [],
    openReceived(lab, Date.now()),
    shownByGrafana(lab),
  ]);
  const known = new Set([...elsewhere, ...asked.map(({ id }) => id)]);
  return {
    issue: [
      ...asked.filter(({ id }) => !elsewhere.has(id)),
      ...received.filter(({ id }) => !known.has(id)).map(({ until: _, ...open }) => open),
    ],
  };
}

export default definePlugin({
  id: 'alertmanager',
  name: 'Alertmanager',
  what: 'Alerts of Prometheus and Grafana',
  about: 'Shows alerts of Alertmanager, Prometheus, VictoriaMetrics and Grafana under "Needs attention".',
  group: 'Metrics',
  popular: 33,
  logo: 'alertmanager',
  provides: { issue },
  sees: [issue],
  finds: {
    images: ['prom/alertmanager', 'quay.io/prometheus/alertmanager'],
    charts: ['alertmanager'],
    port: 9093,
    probe: { path: '/api/v2/status', contains: '"versionInfo"' },
  },
  connect: {
    fields: {
      address: {
        type: 'address',
        label: 'Address',
        optional: true,
        example: 'http://192.0.2.10:9093',
        what: 'Of Alertmanager. Empty when Grafana or another program sends the alerts',
      },
      user: { type: 'text', label: 'User', optional: true },
      password: { type: 'secret', label: 'Password', optional: true },
    },
    basic: { user: '{user}', password: '{password}' },
    guide: {
      get: 'Set up alerts',
      steps: [
        'With Alertmanager, enter its address. Nothing else is needed',
        'For Grafana, connect without an address and copy the *Address for calls*',
        'In Grafana, open *Alerting*, *Contact points* and add one of type *Webhook*',
      ],
      access: 'Read alerts and mute them',
      docs: 'https://prometheus.io/docs/alerting/latest/configuration/#webhook_config',
    },
    test: async (lab) => {
      if (!hasServer(lab)) return { name: 'Alerts', about: 'Waits for alerts' };
      const { versionInfo, cluster } = await lab.get<{
        versionInfo?: { version: string };
        cluster?: { name?: string };
      }>('/api/v2/status');
      if (!versionInfo) throw new HostError('answer', 'There is no Alertmanager at this address');
      return { name: 'Alertmanager', version: versionInfo.version, ...(cluster?.name && { same: cluster.name }) };
    },
  },
  collect: { alerts: { every: '30s', run: collect } },
  actions: {
    mute: {
      on: 'issue',
      run: async (lab, { item, input }) => {
        await muteAlert(lab, serverOf(lab), item.id, input.time);
        lab.refresh('alerts');
      },
    },
    unmute: {
      on: 'issue',
      run: async (lab, { item }) => {
        await unmuteAlert(lab, serverOf(lab), item.id);
        lab.refresh('alerts');
      },
    },
  },
  receiver: { what: 'Gets alerts of Grafana, Prometheus and VictoriaMetrics', handle: receive },
});
