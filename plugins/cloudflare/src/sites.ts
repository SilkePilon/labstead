import type { Draft, site } from '@labstead/sdk';
import { API, type CloudLab, readZones, type Zone } from './api.ts';

interface Group {
  count: number;
  sum?: { visits: number };
  dimensions?: { clientCountryName: string };
}
interface ZoneAnswer {
  zoneTag: string;
  all?: Group[];
  failed?: Group[];
  countries?: Group[];
  blocked?: { action: string }[];
}
interface Answer {
  data?: { viewer?: { zones?: ZoneAnswer[] } } | null;
  errors?: { message: string }[] | null;
}
interface Total {
  until: number;
  requests: number;
  visitors: number;
  errors: number;
  blocked: number;
}

const AT_ONCE = 10;
const MINUTE = 60_000;
const DELAY = 5 * MINUTE;
const LONGEST = 24 * 60 * MINUTE;
const MOST_BLOCKED = 1000;

const traffic = `query Traffic($zones: [string!], $from: Time, $to: Time, $day: Time) {
  viewer {
    zones(filter: { zoneTag_in: $zones }) {
      zoneTag
      all: httpRequestsAdaptiveGroups(
        limit: 1
        filter: { datetime_geq: $from, datetime_lt: $to, requestSource: "eyeball" }
      ) { count sum { visits } }
      failed: httpRequestsAdaptiveGroups(
        limit: 1
        filter: { datetime_geq: $from, datetime_lt: $to, requestSource: "eyeball", edgeResponseStatus_geq: 500 }
      ) { count }
      countries: httpRequestsAdaptiveGroups(
        limit: 30
        orderBy: [sum_visits_DESC]
        filter: { datetime_geq: $day, datetime_lt: $to, requestSource: "eyeball" }
      ) { sum { visits } dimensions { clientCountryName } }
    }
  }
}`;
const firewall = `query Blocked($zones: [string!], $from: Time, $to: Time) {
  viewer {
    zones(filter: { zoneTag_in: $zones }) {
      zoneTag
      blocked: firewallEventsAdaptive(
        limit: ${MOST_BLOCKED}
        filter: { datetime_geq: $from, datetime_lt: $to, action: "block" }
      ) { action }
    }
  }
}`;

const iso = (time: number) => new Date(time).toISOString().replace(/\.\d+Z$/, 'Z');
const keyOf = (zone: Zone) => `traffic ${zone.id}`;

async function ask(lab: CloudLab, query: string, variables: object): Promise<Map<string, ZoneAnswer>> {
  const { data, errors } = await lab.post<Answer>(`${API}/graphql`, { query, variables });
  if (errors?.length || !data?.viewer?.zones) throw new Error(errors?.[0]?.message ?? 'Cloudflare gave no numbers');
  return new Map(data.viewer.zones.map((zone) => [zone.zoneTag, zone]));
}

async function readGroup(lab: CloudLab, zones: Zone[], from: number, to: number, totals: Map<string, Total>) {
  const range = { zones: zones.map(({ id }) => id), from: iso(from), to: iso(to) };
  const day = iso(new Date(to).setUTCHours(0, 0, 0, 0));
  const [numbers, blocked] = await Promise.all([
    ask(lab, traffic, { ...range, day }),
    ask(lab, firewall, range).catch((error: unknown) => {
      lab.log('No blocked requests', error);
      return new Map<string, ZoneAnswer>();
    }),
  ]);
  const found: Draft<typeof site>[] = [];
  for (const zone of zones) {
    const { all, failed, countries } = numbers.get(zone.id) ?? {};
    const before = totals.get(zone.id);
    const total: Total = {
      until: to,
      requests: (before?.requests ?? 0) + (all?.[0]?.count ?? 0),
      visitors: (before?.visitors ?? 0) + (all?.[0]?.sum?.visits ?? 0),
      errors: (before?.errors ?? 0) + (failed?.[0]?.count ?? 0),
      blocked: (before?.blocked ?? 0) + (blocked.get(zone.id)?.blocked?.length ?? 0),
    };
    await lab.keep.set(keyOf(zone), total);
    found.push({ ...siteOf(zone, total), countries: countriesOf(countries) });
  }
  return found;
}

const countriesOf = (groups: Group[] = []) =>
  groups.flatMap(({ sum, dimensions }) =>
    sum?.visits && /^[A-Z]{2}$/.test(dimensions?.clientCountryName ?? '')
      ? [{ code: dimensions!.clientCountryName, visitors: sum.visits }]
      : [],
  );
const siteOf = ({ id, name }: Zone, { requests, visitors, errors, blocked }: Total) => ({
  id,
  name,
  hosts: [name],
  link: `https://${name}`,
  requests,
  visitors,
  errors,
  blocked,
});

export async function collectSites(lab: CloudLab): Promise<Draft<typeof site>[]> {
  const zones = (await readZones(lab)).filter(({ status }) => status === undefined || status === 'active');
  const to = Math.floor((Date.now() - DELAY) / MINUTE) * MINUTE;
  const totals = new Map<string, Total>();
  for (const zone of zones) {
    const total = await lab.keep.get<Total>(keyOf(zone));
    if (total) totals.set(zone.id, total);
  }
  const startOf = (zone: Zone) => Math.max(totals.get(zone.id)?.until ?? 0, to - LONGEST);
  const found: Draft<typeof site>[] = [];
  for (const [from, same] of Map.groupBy(zones, startOf)) {
    for (let index = 0; index < same.length; index += AT_ONCE) {
      const group = same.slice(index, index + AT_ONCE);
      if (from < to) found.push(...(await readGroup(lab, group, from, to, totals)));
      else found.push(...group.map((zone) => siteOf(zone, totals.get(zone.id)!)));
    }
  }
  return found;
}
