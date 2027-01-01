import type { Draft, Lab } from '@labstead/sdk';
import type { powerMeter, stat } from '@labstead/sdk/kinds';
import type { chargePoint } from './kind.ts';

type Point = Draft<typeof chargePoint>;
type Meter = Draft<typeof powerMeter>;
type Maybe = number | null | undefined;
interface Loadpoint {
  title?: string | null;
  mode?: string;
  connected?: boolean;
  charging?: boolean;
  power?: Maybe;
  vehicle?: string | null;
  soc?: Maybe;
  limit?: Maybe;
  energy?: Maybe;
  left?: Maybe;
  total?: Maybe;
  heats?: boolean;
}
export interface Site {
  version: string;
  title?: string | null;
  home?: Maybe;
  solar?: Maybe;
  battery?: { soc?: Maybe } | unknown[] | null;
  batterySoc?: Maybe;
  share?: Maybe;
  points?: Loadpoint[] | null;
}

const WATT_HOURS = 1000;
const SECOND = 1000;
const HOME = 'home';
export const wanted = `(.result // .) | {
  version, title: .siteTitle, home: .homePower, solar: .pvPower, battery, batterySoc,
  share: .statistics["30d"].solarPercentage,
  points: [.loadpoints[]? | {
    title, mode, connected, charging, power: .chargePower, vehicle: .vehicleTitle, soc: .vehicleSoc,
    limit: .effectiveLimitSoc, energy: .sessionEnergy, left: .chargeRemainingDuration, total: .chargeTotalImport,
    heats: .chargerFeatureHeating
  }]
}`.replace(/\s+/g, ' ');

export const readSite = (lab: Lab) => lab.get<Site>('/api/state', { query: { jq: wanted } });

const known: Record<string, Point['mode']> = { off: 'off', pv: 'solar', smart: 'solar', minpv: 'minimum', now: 'fast' };
const sent: Record<string, string> = { off: 'off', solar: 'pv', fast: 'now' };

const nameOf = ({ title }: Loadpoint, place: number) => title || `Charging point ${place + 1}`;
const above = (value: Maybe) => (value && value > 0 ? value : undefined);

const pointItem = (point: Loadpoint, place: number, link: string): Point => ({
  id: String(place + 1),
  name: nameOf(point, place),
  link,
  state: point.charging ? 'charging' : point.connected ? 'connected' : 'free',
  mode: known[point.mode ?? ''] ?? 'off',
  vehicle: point.connected ? point.vehicle || undefined : undefined,
  charge: point.connected ? above(point.soc) : undefined,
  limit: point.connected ? above(point.limit) : undefined,
  power: Math.max(0, point.power ?? 0),
  energy: point.connected && above(point.energy) ? point.energy! / WATT_HOURS : undefined,
  timeLeft: point.charging && above(point.left) ? point.left! * SECOND : undefined,
});

function meterItems(site: Site, points: Loadpoint[], link: string): Meter[] {
  const hasHome = typeof site.home === 'number';
  const used = points.reduce((sum, { power }) => sum + Math.max(0, power ?? 0), 0);
  return [
    ...(hasHome
      ? [
          {
            id: HOME,
            name: site.title || 'Home',
            link,
            measures: 'total' as const,
            power: Math.max(0, site.home!) + used,
          },
        ]
      : []),
    ...points.map(
      (point, place): Meter => ({
        id: String(place + 1),
        name: nameOf(point, place),
        link,
        measures: 'other',
        power: Math.max(0, point.power ?? 0),
        energy: above(point.total),
        within: hasHome ? HOME : undefined,
      }),
    ),
  ];
}

export function siteItems(site: Site, link: string) {
  const points = site.points ?? [];
  const inBattery = Array.isArray(site.battery) ? undefined : site.battery?.soc;
  const battery = inBattery ?? site.batterySoc;
  const number = (id: string, name: string, order: number, unit: string, value: Maybe): Draft<typeof stat>[] =>
    typeof value === 'number' ? [{ id, name, order, unit, value: Math.round(value) }] : [];
  return {
    chargePoint: points.flatMap((point, place) => (point.heats ? [] : [pointItem(point, place, link)])),
    powerMeter: meterItems(site, points, link),
    stat: [
      ...number('solar', 'Solar power', 1, 'W', site.solar),
      ...number('battery', 'Home battery', 2, '%', battery),
      ...number('share', 'Solar share of charging', 3, '%', site.share),
    ],
  };
}

export async function setMode(lab: Lab, id: string, mode: string): Promise<void> {
  await lab.post(`/api/loadpoints/${encodeURIComponent(id)}/mode/${sent[mode]}`);
  await lab.sleep('1s');
  lab.refresh('site');
}
