import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { confirm, copyPostgres, lookInside } from '../../src/updates/move/postgres.ts';
import { docker, handsFor, hasImages, within } from './beside.ts';

const [OLD, NEW] = ['labstead-updates-postgis:17', 'labstead-updates-postgis:18'];
const PLAIN = 'public.ecr.aws/docker/library/postgres:18';
const name = `labstead-updates-gis-${process.pid}`;

const start = async (image: string, more: string[] = []) => {
  await docker('rm', '-f', name).catch(() => undefined);
  await docker(
    ...[
      'run',
      '-d',
      '--name',
      name,
      '--memory',
      '500m',
      '-v',
      `${name}:/var/lib/postgresql/data`,
      '-e',
      'POSTGRES_PASSWORD=maps',
      ...more,
      image,
    ],
  );
  const until = Date.now() + 60_000;
  while ((await within(name, 'pg_isready -q -h 127.0.0.1 -U postgres')).code !== 0) {
    if (Date.now() > until) throw new Error(await docker('logs', '--tail', '20', name));
    await new Promise((done) => setTimeout(done, 200));
  }
};
const sql = async (text: string) => {
  const { code, out, err } = await within(name, 'psql -X -q -At -v ON_ERROR_STOP=1 -U postgres -d maps', {}, text);
  if (code) throw new Error(err);
  return out.trim();
};

describe.skipIf(!hasImages(OLD, NEW))('Postgres with PostGIS and pgvector, on Debian', () => {
  beforeAll(async () => {
    await start(OLD);
    await within(name, 'createdb -U postgres maps');
    await sql(`create extension postgis; create extension vector; 
create table places (id serial primary key, at geography(point), meaning vector(3)); create index on places using gist (at); create index on places using hnsw (meaning vector_l2_ops);
insert into places (at, meaning) select st_makepoint(i / 100.0, 52), array[i, 1, 2]::real[]::vector from generate_series(1, 2000) i;`);
  }, 90_000);
  afterAll(async () => {
    await docker('rm', '-f', name, `${name}-beside`).catch(() => undefined);
    await docker('volume', 'rm', '-f', name).catch(() => undefined);
  });
  test.skipIf(!hasImages(PLAIN))(
    'stops when the new image has no PostGIS',
    async () => {
      await expect(copyPostgres(handsFor(name), PLAIN, 18, { step() {} })).rejects.toThrow(
        'The new image does not contain the extension',
      );
      expect(await sql('select count(*) from places')).toBe('2000');
    },
    60_000,
  );
  test('moves maps and vectors with their indexes', async () => {
    const hands = handsFor(name);
    expect((await lookInside(hands)).extensions.map((one) => one.name).sort()).toEqual(['postgis', 'vector']);
    const copied = await copyPostgres(hands, NEW, 18, { step() {} }).catch((fault) => {
      throw new Error(`${fault.message} ${fault.detail}\n${hands.said.join('\n')}`);
    });
    expect(copied.rows).toBe(2000);
    await start(NEW, ['-e', `PGDATA=${copied.folder}`]);
    await confirm(hands, 18, copied.folder);
    expect(
      await sql(
        "select id from places order by meaning <-> '[7,1,2]' limit 1; select count(*) from places where st_dwithin(at, st_makepoint(1, 52)::geography, 1000)",
      ),
    ).toMatch(/^7\n\d+$/);
    expect(await sql("select count(*) from pg_indexes where tablename = 'places'")).toBe('3');
  }, 120_000);
});
