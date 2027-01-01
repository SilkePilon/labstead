import { type Draft, type database, HttpError, type issue, type job, type stat } from '@labstead/sdk';
import { type Any, DAY, HOUR, MINUTE, pageAt, sumOf, timeOf } from '../../_media/api.ts';
import { lastValues } from './csv.ts';

interface Health {
  status?: string;
  version?: string;
  message?: string;
}
export interface Bucket {
  id: string;
  orgID: string;
  name: string;
  type?: string;
}
interface Task {
  id: string;
  orgID: string;
  name: string;
  status: string;
  every?: string;
  cron?: string;
  latestCompleted?: string;
  lastRunStatus?: string;
  lastRunError?: string;
}
interface Row {
  name: string;
  query: string;
  unit?: string;
}

const PAGE = 100;
const MOST = 1000;
const MOST_SERIES = 10;
const ENGINE = 'InfluxDB';
const results: Record<string, Draft<typeof job>['state']> = {
  success: 'succeeded',
  failed: 'failed',
  started: 'running',
  scheduled: 'scheduled',
};
const units: Record<string, number> = { s: 1000, m: MINUTE, h: HOUR, d: DAY, w: 7 * DAY };
const since = new Map<string, number>();

export function everyOf(text: string | undefined): number | undefined {
  const parts = [...(text ?? '').matchAll(/(\d+)([a-z]+)/g)];
  const known = parts.every(([, , unit = '']) => unit in units);
  return parts.length > 0 && known
    ? sumOf(parts.map(([, count, unit = '']) => Number(count) * units[unit]!))
    : undefined;
}

function reasonOf(error: unknown): string {
  if (error instanceof HttpError) {
    try {
      return (JSON.parse(error.text) as { message?: string }).message ?? error.message;
    } catch {
      return error.message;
    }
  }
  return error instanceof Error ? error.message : 'Unknown error';
}

export const readHealth = (lab: Any) => lab.get<Health>('/health', { ok: [503] });

export async function readBuckets(lab: Any): Promise<Bucket[]> {
  const found: Bucket[] = [];
  for (let offset = 0; offset < MOST; offset += PAGE) {
    const { buckets } = await lab.get<{ buckets?: Bucket[] }>('/api/v2/buckets', { query: { limit: PAGE, offset } });
    if (!Array.isArray(buckets)) throw new Error('There is no InfluxDB 2 at this address');
    found.push(...buckets);
    if (buckets.length < PAGE) break;
  }
  return found.filter(({ type, name }) => type !== 'system' && !name.startsWith('_'));
}

function measuresOf(text: string) {
  const sizes = new Map<string, number>();
  for (const [, labels = '', value] of text.matchAll(/^storage_shard_disk_size\{([^}]*)\} (\S+)$/gm)) {
    const bucket = /bucket="([^"]*)"/.exec(labels)?.[1];
    if (bucket) sizes.set(bucket, (sizes.get(bucket) ?? 0) + Number(value));
  }
  const uptime = Number(/^influxdb_uptime_seconds\S* (\S+)$/m.exec(text)?.[1]);
  return { sizes, startedAt: uptime > 0 ? Math.round((Date.now() - uptime * 1000) / MINUTE) * MINUTE : undefined };
}

export async function collectBuckets(lab: Any): Promise<{ database: Draft<typeof database>[] }> {
  const [health, buckets, metrics] = await Promise.all([
    readHealth(lab),
    readBuckets(lab),
    lab.get<string>('/metrics', { ok: [401, 403, 404] }),
  ]);
  const { sizes, startedAt } = measuresOf(String(metrics));
  const isUp = health.status === 'pass';
  const link = pageAt(lab, '/');
  return {
    database: [
      {
        id: 'server',
        name: ENGINE,
        logo: 'influxdb',
        state: isUp ? 'online' : 'offline',
        engine: ENGINE,
        version: health.version?.replace(/^v/, ''),
        size: sizes.size > 0 ? sumOf([...sizes.values()]) : undefined,
        startedAt,
        link,
      },
      ...buckets.map(({ id, orgID, name }) => ({
        id,
        name,
        logo: 'influxdb',
        state: isUp ? ('online' as const) : ('offline' as const),
        engine: ENGINE,
        size: sizes.get(id),
        link: pageAt(lab, `/orgs/${orgID}/load-data/buckets`),
      })),
    ],
  };
}

export async function collectTasks(lab: Any): Promise<{ job: Draft<typeof job>[] }> {
  const { tasks = [] } = await lab.get<{ tasks?: Task[] }>('/api/v2/tasks', { query: { limit: 500 } });
  return {
    job: tasks.map(({ id, orgID, name, every, cron, status, latestCompleted, lastRunStatus, lastRunError }) => ({
      id,
      name,
      state: results[lastRunStatus ?? ''] ?? 'scheduled',
      enabled: status === 'active',
      every: everyOf(every),
      schedule: cron || undefined,
      lastAt: lastRunStatus ? timeOf(latestCompleted) : undefined,
      problem: lastRunStatus === 'failed' ? lastRunError?.slice(0, 300) || undefined : undefined,
      link: pageAt(lab, `/orgs/${orgID}/tasks/${id}/runs`),
    })),
  };
}

export async function collectQueries(lab: Any): Promise<{ stat: Draft<typeof stat>[]; issue: Draft<typeof issue>[] }> {
  const rows = (lab.settings.queries ?? []) as Row[];
  if (rows.length === 0) return { stat: [], issue: [] };
  const org = (await readBuckets(lab))[0]?.orgID;
  const now = Date.now();
  const found = await Promise.all(
    rows.map(async ({ name, query, unit }, order) => {
      try {
        const text = await lab.post<string>('/api/v2/query', undefined, {
          query: { orgID: org },
          headers: { 'Content-Type': 'application/vnd.flux', Accept: 'application/csv' },
          body: query,
          timeout: '20s',
        });
        const values = lastValues(String(text ?? '')).slice(0, MOST_SERIES);
        since.delete(name);
        return {
          issue: [],
          stat: values.map(({ labels, value }) => {
            const words = values.length > 1 ? Object.values(labels).join(', ') : '';
            return {
              id: `query/${name}${words && `/${words}`}`,
              name: `${name} ${words}`.trim(),
              value,
              unit: unit || undefined,
              order,
            };
          }),
        };
      } catch (error) {
        since.set(name, since.get(name) ?? now);
        return {
          stat: [],
          issue: [
            {
              id: `query/${name}`,
              name: `Query ${name} does not work`,
              why: reasonOf(error).slice(0, 300),
              level: 'look' as const,
              since: since.get(name)!,
            },
          ],
        };
      }
    }),
  );
  return { stat: found.flatMap((one) => one.stat), issue: found.flatMap((one) => one.issue) };
}
