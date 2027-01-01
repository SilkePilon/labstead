import type { Draft, database } from '@labstead/sdk';
import type { Postgres, Row } from './client.ts';

const MOST_DATABASES = 50;
const WORN = 1_500_000_000;
type Database = Draft<typeof database>;

const SLOW = '1 minute';
const activity = `
select current_setting('server_version') as version,
  pg_is_in_recovery() as standby,
  (extract(epoch from pg_postmaster_start_time()) * 1000)::bigint as started,
  current_setting('max_connections') as most,
  (select count(*) from pg_stat_activity where backend_type = 'client backend') as connections,
  (select count(*) from pg_stat_activity where backend_type = 'client backend' and state = 'active'
    and pid <> pg_backend_pid() and now() - query_start > interval '${SLOW}') as slow,
  (select count(*) from pg_stat_activity where wait_event_type = 'Lock' and cardinality(pg_blocking_pids(pid)) > 0) as blocked,
  (select sum(xact_commit + xact_rollback) from pg_stat_database) as queries,
  (select sum(blks_hit) * 100.0 / nullif(sum(blks_hit) + sum(blks_read), 0) from pg_stat_database) as hits,
  (select count(*) from pg_stat_replication where state = 'streaming') as copies,
  (select count(*) from pg_replication_slots where not active) as waiting`;
const lag = `
select (case when pg_is_in_recovery() then
    case when pg_last_wal_receive_lsn() = pg_last_wal_replay_lsn() then 0
      else extract(epoch from now() - pg_last_xact_replay_timestamp()) end
  else (select extract(epoch from max(replay_lag)) from pg_stat_replication) end * 1000)::bigint as lag,
  (select count(*) from pg_stat_wal_receiver) as receiving`;
const sizes = `
select datname as name, age(datfrozenxid) as age,
  case when has_database_privilege(datname, 'connect') or pg_has_role('pg_read_all_stats', 'member')
    then pg_database_size(datname) end as size
from pg_database where not datistemplate and datallowconn
order by size desc nulls last limit ${MOST_DATABASES}`;
const vacuum = `
select (extract(epoch from max(greatest(last_vacuum, last_autovacuum))) * 1000)::bigint as at from pg_stat_user_tables`;

const numberOf = (value: string | null | undefined) =>
  value === null || value === undefined ? undefined : Number(value);
const first = async (client: Postgres, text: string): Promise<Row> => (await client.query(text))[0] ?? {};

export const versionOf = (text: string | null | undefined) => /^\d+(\.\d+)*/.exec(text ?? '')?.[0];

export async function readNow(client: Postgres): Promise<Partial<Database>> {
  const now = await first(client, activity);
  const copy = await first(client, lag);
  const isStandby = now.standby === 't';
  const isCut = isStandby && Number(copy.receiving) === 0;
  return {
    state: isCut ? 'degraded' : 'online',
    problem: isCut ? 'Replication has stopped' : undefined,
    version: versionOf(now.version),
    role: isStandby ? 'copy' : Number(now.copies) > 0 ? 'main' : undefined,
    startedAt: numberOf(now.started),
    connections: numberOf(now.connections),
    maxConnections: numberOf(now.most),
    slow: numberOf(now.slow),
    blocked: numberOf(now.blocked),
    queries: numberOf(now.queries),
    hits: numberOf(now.hits),
    lag: numberOf(copy.lag),
    copies: numberOf(now.copies) || undefined,
  };
}

export async function readSizes(client: Postgres): Promise<Partial<Database>> {
  const rows = await client.query(sizes);
  const { at } = await first(client, vacuum);
  const worn = rows.find(({ age }) => Number(age) > WORN);
  const known = rows.filter(({ size }) => size !== null);
  return {
    size: known.length ? known.reduce((sum, { size }) => sum + Number(size), 0) : undefined,
    databases: rows.map(({ name, size }) => ({ name: name!, size: numberOf(size) })),
    vacuumedAt: numberOf(at),
    ...(worn ? { state: 'degraded', problem: `Vacuum is overdue in ${worn.name}` } : {}),
  };
}
