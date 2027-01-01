import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { confirm, lookInside, type MariaFacts, obstacleOf, release, settle } from '../../src/updates/move/maria.ts';
import { docker, handsFor, hasImages, within } from './beside.ts';

const base = 'public.ecr.aws/docker/library';
const sets: [name: string, old: string, fresh: string, to: number[], client: string, more: string[]][] = [
  ['mariadb', `${base}/mariadb:11.4`, `${base}/mariadb:11.8`, [11, 8], 'mariadb', ['-e', 'MARIADB_AUTO_UPGRADE=1']],
  ['mysql', `${base}/mysql:8.0`, `${base}/mysql:8.4`, [8, 4], 'mysql', []],
];

describe.each(sets)('%s in real containers', (kind, OLD, NEW, to, client, more) => {
  const secret = kind === 'mysql' ? 'plain-$ecret' : "it's a $ecret";
  const name = `labstead-updates-${kind}-${process.pid}`;
  const sql = async (text: string) => {
    const { code, out, err } = await within(name, `${client} -N -B -uroot`, { MYSQL_PWD: secret }, text);
    if (code) throw new Error(err);
    return out.trim();
  };
  const start = async (image: string, options: string[] = []) => {
    await docker('stop', '-t', '10', name).catch(() => undefined);
    await docker('rm', '-f', name).catch(() => undefined);
    await docker(
      ...['run', '-d', '--name', name, '--memory', '700m', '-v', `${name}:/var/lib/mysql`],
      ...[
        '-e',
        `MYSQL_ROOT_PASSWORD=${secret}`,
        '-e',
        'MYSQL_DATABASE=cloud',
        '-e',
        'MYSQL_INITDB_SKIP_TZINFO=1',
        ...options,
        image,
      ],
    );
    const until = Date.now() + 90_000;
    while (Date.now() < until) {
      const { code } = await within(name, `${client} -h 127.0.0.1 -uroot -e 'select 1'`, { MYSQL_PWD: secret });
      if (code === 0) return;
      await new Promise((done) => setTimeout(done, 500));
    }
    throw new Error(await docker('logs', '--tail', '20', name));
  };
  const ready = hasImages(OLD, NEW);
  beforeAll(async () => {
    if (!ready) return;
    await docker(...['volume', 'create', '--opt', 'type=tmpfs', '--opt', 'device=tmpfs', '--opt', 'o=size=900m', name]);
    await docker('run', '-d', '--name', `${name}-keeper`, '-v', `${name}:/keep`, '--entrypoint', 'sleep', OLD, '3600');
    await start(OLD);
    await sql(
      "create table cloud.files (id int primary key auto_increment, name varchar(99)); insert into cloud.files (name) values ('a'), ('b')",
    );
  }, 120_000);
  afterAll(async () => {
    await docker('rm', '-f', name, `${name}-keeper`).catch(() => undefined);
    await docker('volume', 'rm', '-f', name).catch(() => undefined);
  });

  test.skipIf(!ready)(
    'reads, settles, upgrades itself and is checked',
    async () => {
      const hands = handsFor(name);
      const facts = await lookInside(hands);
      expect(facts).toMatchObject({ maria: kind === 'mariadb', replica: false, tables: ['cloud.files'] });
      expect(obstacleOf(facts, to)).toBeUndefined();
      await settle(hands);
      await release(hands);
      await settle(hands);
      await start(NEW, more);
      const until = Date.now() + 60_000;
      let tables: number | undefined;
      let last: unknown;
      while (tables === undefined && Date.now() < until) {
        tables = await confirm(hands, facts.tables, to).catch((fault) => {
          last = `${fault.message} ${fault.detail}`;
          return undefined;
        });
        await new Promise((done) => setTimeout(done, 500));
      }
      expect(tables, String(last)).toBe(1);
      expect(await sql('select count(*) from cloud.files')).toBe('2');
    },
    180_000,
  );
});

describe('what stops an upgrade', () => {
  const facts: MariaFacts = {
    version: [8, 0, 40],
    maria: false,
    size: 1,
    free: 1e10,
    native: 0,
    replica: false,
    tables: [],
  };
  test.each([
    [{}, [8, 4], undefined],
    [{}, [9, 7], 'MySQL 8.4 has to be installed first'],
    [{ version: [8, 4, 2] }, [9, 7], undefined],
    [
      { version: [8, 4, 2], native: 2 },
      [9, 7],
      '2 users sign in with mysql_native_password, which MySQL 9 no longer has',
    ],
    [{ version: [9, 7] }, [26, 10], 'The way to this version is not known here'],
    [{ replica: true }, [8, 4], 'Replication is in use. Update this database by hand'],
    [{ maria: true, version: [11, 4] }, [12, 3], undefined],
  ])('%j to %j: %s', (more, to, text) => expect(obstacleOf({ ...facts, ...more }, to)).toBe(text));
});
