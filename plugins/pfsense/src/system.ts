import type { Draft, internet, issue, machine } from '@labstead/sdk';
import type { Row } from '../../_arr/api.ts';
import { pageAt } from '../../_arr/api.ts';
import { numberOf, startOf } from '../../_lan/device.ts';
import { type Gateway, gatewayIssues, isPublic, lineOf } from '../../_lan/gateways.ts';
import { ratesOf } from '../../_mesh/traffic.ts';
import { cardsOf, isOutside, read, rowsOf, type SenseLab } from './api.ts';

const spans: Record<string, number> = { day: 86_400, hour: 3600, minute: 60, second: 1 };
export const secondsOf = (uptime: unknown) =>
  [...String(uptime ?? '').matchAll(/(\d+)\s*(day|hour|minute|second)s?/gi)].reduce(
    (sum, [, number, unit]) => sum + Number(number) * spans[unit!.toLowerCase()]!,
    0,
  ) || undefined;

const ABOUT_AGE = 60 * 60_000;
let about: { at: number; version: string; host?: string } | undefined;
export async function aboutOf(lab: SenseLab) {
  if (about && Date.now() - about.at < ABOUT_AGE) return about;
  const [{ version }, names] = await Promise.all([
    read(lab, 'system/version'),
    read(lab, 'system/hostname').catch((): Row => ({})),
  ]);
  const host = [names.hostname, names.domain].filter(Boolean).join('.') || undefined;
  about = { at: Date.now(), version: String(version).replace(/-RELEASE$/, ''), host };
  return about;
}

export async function collectSystem(lab: SenseLab): Promise<{ machine: Draft<typeof machine> }> {
  const [system, { version, host }, cards] = await Promise.all([
    read(lab, 'status/system'),
    aboutOf(lab),
    cardsOf(lab),
  ]);
  const load = (Array.isArray(system.cpu_load_avg) ? system.cpu_load_avg[0] : system.cpu_load_avg) as unknown;
  const addresses = cards.filter((card) => !isOutside(card)).flatMap(({ ipaddr, ipaddrv6 }) => [ipaddr, ipaddrv6]);
  return {
    machine: {
      id: 'firewall',
      name: host?.split('.')[0] ?? 'pfSense',
      state: 'online',
      type: 'physical',
      shape: 'router',
      cpu: numberOf(system.cpu_usage),
      load: numberOf(load),
      threads: numberOf(system.cpu_count),
      temperature: numberOf(system.temp_c),
      bootedAt: startOf(secondsOf(system.uptime)),
      model: system.platform || undefined,
      chip: system.cpu_model || undefined,
      os: 'pfSense',
      osVersion: version,
      hostnames: host ? [host] : undefined,
      macs: [...new Set(cards.flatMap(({ macaddr }) => (macaddr ? [String(macaddr)] : [])))],
      ips: addresses.filter((ip) => ip && ip !== '127.0.0.1'),
    },
  };
}

const gatewayOf = (row: Row): Gateway => ({
  name: row.name,
  state: /down|offline/i.test(row.status) ? 'down' : /loss|delay/i.test(row.substatus) ? 'slow' : 'up',
  latency: numberOf(row.delay) || undefined,
  loss: numberOf(row.loss),
});
interface Lists {
  internet: Draft<typeof internet>[];
  issue: Draft<typeof issue>[];
}
export async function collectLine(lab: SenseLab): Promise<Lists> {
  const [status, cards] = await Promise.all([rowsOf(lab, 'status/gateways'), cardsOf(lab)]);
  const gateways = status.map(gatewayOf);
  if (!gateways.length) return { internet: [], issue: [] };
  const outside = cards.filter(isOutside);
  const sum = (name: string) => outside.reduce((all, card) => all + (numberOf(card[name]) ?? 0), 0);
  return {
    internet: [
      {
        id: 'internet',
        name: 'Internet',
        ...lineOf(gateways),
        ...(outside.length ? ratesOf('line', sum('outbytes'), sum('inbytes')) : {}),
        publicIp: outside.map(({ ipaddr }) => ipaddr).find(isPublic),
      },
    ],
    issue: await gatewayIssues(lab, gateways, pageAt(lab, '/status_gateways.php')),
  };
}
