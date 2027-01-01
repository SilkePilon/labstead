import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  confirm,
  copyPostgres,
  differences,
  lookInside,
  obstacleOf,
  type PostgresFacts,
} from '../../src/updates/move/postgres.ts';
import { docker, handsFor, hasImages, within } from './beside.ts';

const base = 'public.ecr.aws/docker/library/postgres';
const [OLD, NEW] = [`${base}:17-alpine`, `${base}:18-alpine`];
const name = `labstead-updates-pg-${process.pid}`;
const volume = `${name}-data`;
const secret = "it's a $ecret";

const start = async (image: string, more: string[] = []) => {
  await docker('rm', '-f', name).catch(() => undefined);
  await docker(
    ...['run', '-d', '--name', name, '--memory', '400m', '-v', `${volume}:/var/lib/postgresql/data`],
    ...['-e', 'POSTGRES_USER=cloud', '-e', `POSTGRES_PASSWORD=${secret}`, '-e', 'POSTGRES_DB=cloud', ...more, image],
  );
  const until = Date.now() + 40_000;
  while (Date.now() < until) {
    const { code } = await within(name, 'pg_isready -q -h 127.0.0.1 -U cloud');
    if (code === 0) return;
    await new Promise((done) => setTimeout(done, 200));
  }
  throw new Error(await docker('logs', '--tail', '20', name));
};
const sql = async (text: string, database = 'cloud') => {
  const { code, out, err } = await within(name, `psql -X -q -At -v ON_ERROR_STOP=1 -U cloud -d ${database}`, {}, text);
  if (code) throw new Error(err);
  return out.trim();
};
const overNetwork = (user: string, password: string, database: string, text: string) =>
  within(name, `psql -X -At -h "$(hostname -i)" -U ${user} -d ${database} -c "${text}"`, { PGPASSWORD: password });

const life = `
create extension pg_trgm; create extension hstore;
create role reader login password 'read only'; 
create table photos (id bigserial primary key, name text not null, taken timestamptz default now(), score double precision, tags text[], info jsonb, raw bytea, more hstore);
insert into photos (name, taken, score, tags, info, raw, more)
  select 'photo ' || i, timestamptz '2026-01-01' + i * interval '1 minute', i / 3.0, array['a', 'b' || i], jsonb_build_object('i', i), decode(md5(i::text), 'hex'), hstore('k', i::text) from generate_series(1, 20000) i;
create index on photos using gin (name gin_trgm_ops);
create view newest as select * from photos order by taken desc limit 10;
create materialized view counted as select count(*) from photos;
create function twice(integer) returns integer language sql as 'select $1 * 2';
create schema "Odd Name"; create table "Odd Name"."t" (t text, "select" int); insert into "Odd Name"."t" values ('x', 1), (null, 2);
create table days (day date, value int) partition by range (day);
create table days_26 partition of days for values from ('2026-01-01') to ('2027-01-01'); insert into days values ('2026-05-05', 5);
grant select on photos to reader;
select lo_from_bytea(0, 'large');
alter system set work_mem = '7MB';
create database wiki; 
alter database cloud set timezone = 'Europe/Amsterdam';
`;

describe.skipIf(!hasImages(OLD, NEW))('Postgres 17 to 18 in real containers', () => {
  beforeAll(async () => {
    await start(OLD);
    await sql(life);
    await sql(
      "create table pages (id int primary key, body text); insert into pages select i, repeat('x', i) from generate_series(1, 500) i",
      'wiki',
    );
    await sql('create table notes (id int); insert into notes values (7)', 'postgres');
    await sql('select pg_reload_conf()');
  }, 60_000);
  afterAll(async () => {
    await docker('rm', '-f', name, `${name}-beside`).catch(() => undefined);
    await docker('volume', 'rm', '-f', volume).catch(() => undefined);
  });

  test('reads what is there', async () => {
    const facts = await lookInside(handsFor(name));
    expect(facts).toMatchObject({
      super: true,
      mount: '/var/lib/postgresql/data',
      folder: '/var/lib/postgresql/data',
      encoding: 'UTF8',
    });
    expect(facts.databases.map((one) => one.name)).toEqual(['cloud', 'postgres', 'template1', 'wiki']);
    expect(facts.extensions.map((one) => one.name).sort()).toEqual(['hstore', 'pg_trgm']);
    expect(obstacleOf(facts)).toBeUndefined();
  });

  test('copies everything, compares it, and the old data stays as it was', async () => {
    const hands = handsFor(name);
    const steps: string[] = [];
    const copied = await copyPostgres(hands, NEW, 18, { step: (text) => steps.push(text) }).catch((fault) => {
      throw new Error(`${fault.message} ${fault.detail}\n${hands.said.join('\n')}`);
    });
    expect(copied).toMatchObject({ folder: '/var/lib/postgresql/data/pg18', databases: 4, tables: 6, skipped: [] });
    expect(copied.rows).toBe(20_000 + 1 + 2 + 1 + 500 + 1);
    expect(steps).toContain('Comparing wiki…');
    expect((await overNetwork('cloud', secret, 'cloud', 'select 1')).code).not.toBe(0);

    await start(NEW, ['-e', `PGDATA=${copied.folder}`]);
    await confirm(hands, 18, copied.folder);
    expect((await overNetwork('cloud', secret, 'cloud', 'select count(*) from photos')).out.trim()).toBe('20000');
    expect((await overNetwork('reader', 'read only', 'cloud', 'select max(id) from photos')).out.trim()).toBe('20000');
    expect((await overNetwork('reader', 'wrong', 'cloud', 'select 1')).code).not.toBe(0);
    expect(
      await sql(
        "show work_mem; show timezone; select twice(21); insert into photos (name) values ('new') returning id",
      ),
    ).toBe('7MB\nEurope/Amsterdam\n42\n20001');
    expect(await sql("select count(*) from pg_roles where rolname = 'labstead_copy'")).toBe('0');

    await start(OLD);
    expect(await sql('select count(*) from photos')).toBe('20000');
    expect((await overNetwork('cloud', secret, 'cloud', 'select 1')).code).toBe(0);
    expect(await sql("select count(*) from pg_roles where rolname = 'labstead_copy'")).toBe('0');
  }, 120_000);

  test('a second try keeps the first copy, takes a new folder and needs no own settings', async () => {
    await sql('alter system reset all; select pg_reload_conf()');
    expect(await copyPostgres(handsFor(name), NEW, 18, { step() {} })).toMatchObject({
      tables: 6,
      folder: '/var/lib/postgresql/data/pg18-2',
    });
    await start(OLD);
  }, 120_000);

  test('stops before anything changes when an extension is missing', async () => {
    const folder = (await within(name, 'pg_config --sharedir')).out.trim();
    await within(
      name,
      `printf "comment = 'own'\\ndefault_version = '1.0'\\n" > ${folder}/extension/homemade.control; echo 'select 1;' > ${folder}/extension/homemade--1.0.sql`,
    );
    await sql('create extension homemade', 'wiki');
    await expect(copyPostgres(handsFor(name), NEW, 18, { step() {} })).rejects.toThrow(
      'The new image does not contain the extension homemade',
    );
    expect((await overNetwork('cloud', secret, 'wiki', 'select count(*) from pages')).out.trim()).toBe('500');
    await sql('drop extension homemade', 'wiki');
  }, 60_000);

  test('opens the database again when the copy fails halfway', async () => {
    const hands = handsFor(name);
    const { beside } = hands;
    hands.beside = (command, ask) =>
      ask?.env?.DATABASE === 'wiki' ? Promise.resolve({ code: 1, out: '', err: 'disk full' }) : beside(command, ask);
    await expect(copyPostgres(hands, NEW, 18, { step() {} })).rejects.toThrow('Copying wiki failed');
    expect((await overNetwork('cloud', secret, 'cloud', 'select count(*) from photos')).out.trim()).toBe('20000');
    expect((await within(name, 'ls /var/lib/postgresql/data | grep pg18')).out.trim().split('\n')).toEqual(['pg18']);
  }, 60_000);
});

describe('what stops a move', () => {
  const facts = {
    ...{
      version: 170_006,
      super: true,
      tablespaces: 0,
      slots: 0,
      prepared: 0,
      standby: false,
      subscriptions: 0,
      mount: '/data',
      free: 1e10,
    },
    ...{ databases: [{ name: 'a', size: 1e9 }], extensions: [] },
  } as unknown as PostgresFacts;
  test.each([
    [{}, undefined],
    [{ super: false }, 'The user of the database is not an administrator'],
    [{ slots: 1 }, 'Replication is in use. Move this database by hand'],
    [{ tablespaces: 1 }, 'Data lies in extra tablespaces. Move this database by hand'],
    [{ mount: '/' }, 'The data is not on a volume'],
    [{ free: 1e9 }, 'Not enough free space for a second copy of the data'],
    [
      { extensions: [{ name: 'timescaledb', version: '2' }] },
      'TimescaleDB needs its own steps for a new major version',
    ],
  ])('%j: %s', (more, text) => expect(obstacleOf({ ...facts, ...more })).toBe(text));
  test('names the first table that differs', () =>
    expect(differences('table a|1|2\ntable b|3|4\n', 'table a|1|2\ntable b|3|5\n')).toEqual(['table b|3|4']));
});
