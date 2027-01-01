import {
  address,
  certificate,
  check,
  type Draft,
  definePlugin,
  HostError,
  type LabOf,
  secret,
  text,
} from '@labstead/sdk';
import { samplesOf } from '../_checks/metrics.ts';
import { problemOf } from '../_checks/values.ts';

const fields = {
  address: address({ optional: false, label: 'Address', example: 'http://192.0.2.10:8080' }),
  user: text({ optional: true, label: 'User' }),
  password: secret({ optional: true, label: 'Password' }),
};
type GatusLab = LabOf<typeof fields, Record<never, never>>;
interface Result {
  status?: number;
  hostname?: string;
  duration: number;
  errors?: string[];
  conditionResults?: { condition: string; success: boolean }[];
  success: boolean;
  timestamp: string;
}
interface Endpoint {
  name: string;
  group?: string;
  key: string;
  results?: Result[] | null;
}
interface Measured {
  types: Map<string, string>;
  ends: Map<string, number>;
}

const SEEN = 30;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NANO = 1e6;
const PAUSE = 30 * 60_000;
const types: Record<string, Draft<typeof check>['type']> = {
  HTTP: 'http',
  TCP: 'tcp',
  TLS: 'tcp',
  STARTTLS: 'tcp',
  ICMP: 'ping',
  DNS: 'dns',
};
const ends = new Map<string, number>();
let quietUntil = 0;

const readEndpoints = async (lab: GatusLab, size: number): Promise<Endpoint[]> => {
  const list = await lab.get<Endpoint[] | string>('/api/v1/endpoints/statuses', { query: { page: 1, pageSize: size } });
  if (!Array.isArray(list)) throw new Error('There is no Gatus at this address');
  return list;
};

async function readMetrics(lab: GatusLab): Promise<Measured> {
  const found: Measured = { types: new Map(), ends: new Map() };
  if (Date.now() < quietUntil) return found;
  const text = await lab.get<unknown>('/metrics').catch((error: unknown) => {
    if (error instanceof HostError && error.code !== 'stopped') return '';
    throw error;
  });
  const samples = typeof text === 'string' ? samplesOf(text) : [];
  for (const { name, labels, value } of samples) {
    if (name === 'gatus_results_endpoint_success') found.types.set(labels.key!, labels.type!);
    if (name === 'gatus_results_certificate_expiration_seconds') found.ends.set(labels.key!, value);
  }
  if (!found.types.size) quietUntil = Date.now() + PAUSE;
  return found;
}

const words = (name: string) => name.charAt(0) + name.slice(1).toLowerCase().replaceAll('_', ' ');
function failureOf({ errors, conditionResults, status }: Result): string | undefined {
  if (errors?.[0]) return problemOf(errors[0]);
  const condition = conditionResults?.find(({ success }) => !success)?.condition;
  const [, name, value = '', wanted = ''] = condition?.match(/^\[(\w+)\] \((.*?)\) (.+)$/) ?? [];
  const expected = wanted.replace(/^== /, '').slice(0, 40);
  if (name === 'STATUS') return Number(value) >= 400 ? `HTTP ${value}` : `HTTP ${value || status}, not ${expected}`;
  return name ? `${words(name)} is ${value.slice(0, 40)}, not ${expected}` : condition?.slice(0, 120);
}
const sinceOf = (results: Result[]) => {
  const now = results.at(-1)?.success;
  const before = results.findLastIndex(({ success }) => success !== now);
  return before < 0 ? undefined : Date.parse(results[before + 1]!.timestamp);
};
function endOf(key: string, seconds: number, at: number): number {
  const fresh = Math.round(at + seconds * 1000);
  const before = ends.get(key);
  if (before !== undefined && Math.abs(before - fresh) < HOUR) return before;
  ends.set(key, fresh);
  return fresh;
}

async function collect(lab: GatusLab) {
  const [endpoints, measured] = await Promise.all([readEndpoints(lab, SEEN), readMetrics(lab)]);
  const names = Map.groupBy(endpoints, ({ name }) => name);
  const certificates: Draft<typeof certificate>[] = [];
  const checks = endpoints.flatMap(({ name, group, key, results }): Draft<typeof check>[] => {
    const last = results?.at(-1);
    if (!last) return [];
    const at = Date.parse(last.timestamp);
    const link = new URL(`endpoints/${key}`, `${lab.config.address.replace(/\/+$/, '')}/`).href;
    const left = measured.ends.get(key);
    const host = last.hostname;
    if (left && host) certificates.push({ id: key, name: host, hosts: [host], expiresAt: endOf(key, left, at), link });
    return [
      {
        id: key,
        name: names.get(name)!.length > 1 && group ? `${name} (${group})` : name,
        link,
        state: last.success ? 'running' : 'down',
        since: sinceOf(results!),
        up: last.success ? 100 : 0,
        responseTime: last.success ? last.duration / NANO : undefined,
        checkedAt: at,
        type: types[measured.types.get(key) ?? ''] ?? (last.status ? 'http' : undefined),
        target: host,
        problem: last.success ? undefined : failureOf(last),
      },
    ];
  });
  return { check: checks, certificate: certificates };
}

export default definePlugin({
  id: 'gatus',
  name: 'Gatus',
  what: 'Checks, response times and certificates',
  about: 'Shows the checks of Gatus with their response time, what failed, and when certificates end.',
  group: 'Metrics',
  popular: 35,
  logo: 'gatus',
  provides: { check, certificate },
  finds: {
    images: ['twin/gatus', 'twinproduction/gatus'],
    charts: ['gatus'],
    port: 8080,
    probe: { path: '/api/v1/config', contains: '"oidc"' },
  },
  connect: {
    fields,
    basic: { user: '{user}', password: '{password}' },
    guide: {
      get: 'Find password',
      steps: [
        'Most need no login, so leave the user and password empty',
        'Otherwise the user is in *security*, *basic* of the configuration',
        'Add *metrics: true* to see certificates and the type of each check',
      ],
      access: 'Read only',
      docs: 'https://github.com/TwiN/gatus#security',
    },
    test: async (lab) => {
      const endpoints = await readEndpoints(lab, 1).catch((error: unknown) => {
        if (!(error instanceof HostError) || error.code !== 'login') throw error;
        throw new HostError('login', 'The user or password is wrong. A Gatus with OIDC cannot be connected');
      });
      return { name: 'Gatus', about: `${endpoints.length} ${endpoints.length === 1 ? 'check' : 'checks'}` };
    },
  },
  collect: { checks: { every: '30s', gives: ['check', 'certificate'], run: collect } },
  history: {
    on: ['check'],
    read: async (lab, { item, field, from, to }) => {
      if (field !== 'responseTime') return [];
      const age = Date.now() - from;
      const span = age <= DAY ? '24h' : age <= 7 * DAY ? '7d' : '30d';
      const path = `/api/v1/endpoints/${encodeURIComponent(item.id)}/response-times/${span}/history`;
      const { timestamps = [], values = [] } = await lab.get<{ timestamps?: number[]; values?: number[] }>(path);
      return timestamps.flatMap((time, index): [number, number][] =>
        values[index] && time >= from && time <= to ? [[time, values[index]]] : [],
      );
    },
  },
});
