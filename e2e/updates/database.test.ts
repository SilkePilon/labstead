import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { attempt, inMock, MOCK, run, whyIdle } from './lab.ts';
import { copyImage, imageOf } from './registry.ts';
import { UpdatesSite } from './site.ts';
import { appOf, clear, fileOf, nameOf, running, stack } from './stacks.ts';

const idle = await whyIdle('docker');
const base = 'public.ecr.aws/docker/library';
const secret = 'only for this test';
const postgres = `    environment:
      POSTGRES_PASSWORD: ${secret}
    volumes:
      - data:/var/lib/postgresql/data
`;
const maria = `    environment:
      MARIADB_ROOT_PASSWORD: ${secret}
      MARIADB_DATABASE: cloud
    volumes:
      - data:/var/lib/mysql
`;
const volumes = 'volumes:\n  data:\n';
const inside = (service: string, command: string, input?: string) =>
  run('docker', ['exec', '-i', MOCK, 'docker', 'exec', '-i', nameOf(service), 'sh', '-c', command], input);
const sql = (service: string, text: string) => inside(service, 'psql -X -q -At -v ON_ERROR_STOP=1 -U postgres', text);
const ready = async (service: string, command: string) => {
  const until = Date.now() + 90_000;
  while (
    !(await attempt('docker', ['exec', MOCK, 'docker', 'exec', nameOf(service), 'sh', '-c', `${command} && echo yes`]))
  ) {
    if (Date.now() > until) throw new Error(`${service} does not start`);
    await new Promise((done) => setTimeout(done, 300));
  }
};
const createVisits = (rows: number) =>
  `create table visits (id bigserial primary key, note text); insert into visits (note) select md5(i::text) from generate_series(1, ${rows}) i;`;

describe.skipIf(idle)(`databases on Docker${idle && `. ${idle}`}`, () => {
  const site = new UpdatesSite({ plugins: ['docker'] });
  beforeAll(async () => {
    await clear('photos', 'wiki', 'shelf');
    await Promise.all([
      copyImage(`${base}/postgres:17-alpine`, 'postgres', '17-alpine').then(() =>
        copyImage(`${base}/postgres:18-alpine`, 'postgres', '18-alpine'),
      ),
      copyImage(`${base}/mariadb:11.4`, 'mariadb', '11.4').then(() =>
        copyImage(`${base}/mariadb:11.8`, 'mariadb', '11.8'),
      ),
    ]);
    const image = imageOf('postgres', '17-alpine');
    await stack(
      'photos',
      {
        'photos-db': { image, more: postgres },
        'photos-app': { image: `${base}/busybox:1.38`, more: '    command: ["sleep", "1000000"]\n' },
      },
      volumes,
    );
    await stack('wiki', { 'wiki-db': { image, more: postgres } }, volumes);
    await stack('shelf', { shelf: { image: imageOf('mariadb', '11.4'), more: maria } }, volumes);
    await Promise.all(['photos-db', 'wiki-db'].map((name) => ready(name, 'pg_isready -q -h 127.0.0.1 -U postgres')));
    await ready('shelf', `mariadb -h 127.0.0.1 -uroot -p'${secret}' -e 'select 1'`);
    await sql('photos-db', createVisits(50_000));
    await sql('wiki-db', createVisits(600_000));
    await inside(
      'shelf',
      `mariadb -uroot -p'${secret}' cloud`,
      "create table books (id int primary key, name text); insert into books values (1, 'one'), (2, 'two');",
    );
    await inMock(
      `docker run -d --name ${nameOf('writer')} --label com.docker.compose.project=${nameOf('photos')} --network ${nameOf('photos')}_default -e PGPASSWORD='${secret}' --entrypoint sh ${image} -c "while :; do psql -q -h photos-db -U postgres -c \\"insert into visits (note) values ('app')\\" 2>/dev/null; sleep 0.2; done"`,
    );
    await site.open();
    await site.connected('docker');
  }, 300_000);
  afterAll(async () => {
    await site.close();
    await clear('photos', 'wiki', 'shelf');
  });
  const offerOf = async (service: string, available: string) => {
    await appOf(site, service);
    const tracked = await site.until(`version of ${service}`, async () => {
      const list = (await site.owner.call('updates.tracked', {})) as {
        id: string;
        source: string;
        target: { id: string };
      }[];
      const app = await appOf(site, service);
      return list.find(({ source, target }) => target.id === app && /postgres|mariadb/.test(source))?.id;
    });
    await site.check(tracked);
    return site.until(
      `offer of ${service}`,
      () => {
        const found = [site.waiting(tracked), site.waiting(`${tracked}~major`)].find(
          (one) => one?.available === available,
        );
        return (
          found?.checks.some(({ name }) => name === 'Migration' || name === 'Database') &&
          found.files.length > 0 &&
          found
        );
      },
      90_000,
    );
  };

  it.concurrent('moves Postgres while an app keeps writing, loses nothing and can go back', async () => {
    const offer = await offerOf('photos-db', '18');
    expect(offer).toMatchObject({
      state: 'review',
      verdict: 'Data migration required',
      undo: true,
      loses: true,
      needs: ['data', 'restart'],
    });
    await site.install({ ids: [offer.id], when: 'now' });
    const [done] = await site.ended(offer.target.id, 1, 300_000);
    expect(done).toMatchObject({ state: 'installed', undo: true, loses: true });
    expect(done!.steps.map(({ name, state }) => `${name} ${state}`)).toEqual([
      'Stopped done',
      'Copied done',
      'Started done',
      'Verified done',
    ]);
    expect(await running('photos-db')).toBe(`${imageOf('postgres', '18-alpine')} true`);
    expect(await sql('photos-db', 'show server_version')).toMatch(/^18/);
    const [written, highest] = (await sql('photos-db', 'select count(*), max(id) from visits')).split('|').map(Number);
    expect(written).toBeGreaterThan(50_000);
    await site.until(
      'new row of the app',
      async () => Number(await sql('photos-db', 'select max(id) from visits')) > highest!,
    );
    expect(await fileOf('photos')).toContain('PGDATA: /var/lib/postgresql/data/pg18');
    await site.owner.call('updates.undo', { id: done!.id });
    await site.until('rollback', async () => (await site.past(offer.target.id))[0]?.state === 'rolledBack', 120_000);
    await ready('photos-db', 'pg_isready -q -h 127.0.0.1 -U postgres');
    expect(await sql('photos-db', 'show server_version')).toMatch(/^17/);
    expect(Number(await sql('photos-db', 'select count(*) from visits'))).toBeGreaterThan(50_000);
    expect(await fileOf('photos')).not.toContain('PGDATA');
  }, 500_000);

  it.concurrent('upgrades MariaDB by its own way', async () => {
    const offer = await offerOf('shelf', '11.8');
    expect(offer).toMatchObject({ state: 'review', undo: false });
    await site.install({ ids: [offer.id], when: 'now' });
    const [done] = await site.ended(offer.target.id, 1, 300_000);
    expect(done).toMatchObject({ state: 'installed', undo: false });
    expect(
      await inside('shelf', `mariadb -N -B -uroot -p'${secret}' cloud -e 'select version(), count(*) from books'`),
    ).toMatch(/^11\.8.*\t2$/);
  }, 400_000);

  it('starts over when the server is killed during the copy', async () => {
    const offer = await offerOf('wiki-db', '18');
    await site.install({ ids: [offer.id], when: 'now' });
    await site.until(
      'copying',
      () => site.waiting(offer.id)?.steps.some(({ id, state }) => id === 'copy' && state === 'busy'),
      120_000,
    );
    await site.stop('SIGKILL');
    await site.again();
    const [done] = await site.ended(offer.target.id, 1, 400_000);
    expect(done).toMatchObject({ state: 'installed' });
    expect(await sql('wiki-db', 'select count(*) from visits')).toBe('600000');
    expect(await sql('wiki-db', 'show server_version')).toMatch(/^18/);
    expect(await sql('wiki-db', "select count(*) from pg_roles where rolname like 'labstead%'")).toBe('0');
  }, 600_000);
});
