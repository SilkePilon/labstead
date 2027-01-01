import type { Draft, internet, issue } from '@labstead/sdk';
import type { Row } from '../../_arr/api.ts';
import { pageAt } from '../../_arr/api.ts';
import { numberOf } from '../../_lan/device.ts';
import { type Gateway, gatewayIssues, isPublic, lineOf } from '../../_lan/gateways.ts';
import { ratesOf } from '../../_mesh/traffic.ts';
import { cardsOf, readIfAllowed, type SenseLab } from './api.ts';

const states: Record<string, Gateway['state']> = {
  none: 'up',
  down: 'down',
  force_down: 'down',
  delay: 'slow',
  loss: 'slow',
  'delay+loss': 'slow',
};
const gatewayOf = (row: Row): Gateway => ({
  name: row.name,
  state: states[row.status] ?? 'up',
  latency: numberOf(String(row.delay).replace(/\s*ms$/, '')),
  loss: numberOf(String(row.loss).replace(/\s*%$/, '')),
});

interface Lists {
  internet: Draft<typeof internet>[];
  issue: Draft<typeof issue>[];
}
export async function collectLine(lab: SenseLab): Promise<Lists> {
  const [status, traffic, cards] = await Promise.all([
    readIfAllowed<{ items: Row[] }>(lab, 'routes/gateway/status'),
    readIfAllowed<{ interfaces: Record<string, Row> }>(lab, 'diagnostics/traffic/interface'),
    cardsOf(lab),
  ]);
  const gateways = (status?.items ?? []).map(gatewayOf);
  if (!gateways.length) return { internet: [], issue: [] };
  const outside = cards.filter(({ isOutside }) => isOutside);
  const counted = outside.flatMap(({ id }) => traffic?.interfaces[id] ?? []);
  const sum = (name: string) => counted.reduce((all, one) => all + (numberOf(one[name]) ?? 0), 0);
  const rates = counted.length ? ratesOf('line', sum('bytes transmitted'), sum('bytes received')) : {};
  return {
    internet: [
      {
        id: 'internet',
        name: 'Internet',
        ...lineOf(gateways),
        ...rates,
        publicIp: outside.flatMap(({ ips }) => ips).find(isPublic),
      },
    ],
    issue: await gatewayIssues(lab, gateways, pageAt(lab, '/ui/routing/configuration')),
  };
}
