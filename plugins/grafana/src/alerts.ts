import type { Alert } from '../../_alerts/alerts.ts';
import type { Manager } from '../../_alerts/manager.ts';
import { type Any, pageAt } from '../../_media/api.ts';

const pathOf = (url: string | undefined) => /^https?:\/\/[^/]+(\/.*)$/.exec(url ?? '')?.[1];

function pageOf({ annotations = {}, generatorURL }: Alert): string {
  const { __dashboardUid__: dashboard, __panelId__: panel } = annotations;
  if (dashboard) return `/d/${encodeURIComponent(dashboard)}${panel ? `?viewPanel=${encodeURIComponent(panel)}` : ''}`;
  const found = /\/alerting\/.*$/.exec(pathOf(generatorURL) ?? '')?.[0];
  return found ?? '/alerting/list';
}

export const managerOf = (lab: Any): Manager => ({
  name: 'Grafana',
  path: '/api/alertmanager/grafana',
  linkOf: (alert) => pageAt(lab, pageOf(alert)),
});
