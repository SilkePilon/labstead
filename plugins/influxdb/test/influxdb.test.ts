import { openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { everyOf } from '../src/collect.ts';
import { lastValues, readCsv } from '../src/csv.ts';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:8086', token: 'test' };
const BUCKETS = 'GET /api/v2/buckets?limit=100&offset=0';
const QUERY = 'POST /api/v2/query?orgID=org1';
const bucket = (id: string, name: string, type = 'user') => ({ id, orgID: 'org1', name, type });
const metrics = `# HELP storage_shard_disk_size
storage_shard_disk_size{bucket="b1",engine="tsm1",id="1"} 1000
storage_shard_disk_size{bucket="b1",engine="tsm1",id="2"} 500
storage_shard_disk_size{bucket="sys",engine="tsm1",id="3"} 20
influxdb_uptime_seconds{id="x"} 3600.5
`;
const answers = {
  'GET /health': { name: 'influxdb', status: 'pass', version: 'v2.10.3' },
  'GET /metrics': metrics,
  [BUCKETS]: { buckets: [bucket('b1', 'sensors'), bucket('sys', '_monitoring', 'system')] },
  'GET /api/v2/tasks?limit=500': { tasks: [] },
};
const open = (more = {}, queries: object[] = []) =>
  openPlugin(folder, { answers: { ...answers, ...more }, fields, settings: { queries: queries as never } });
const csv = (...rows: string[]) => `${rows.join('\r\n')}\r\n\r\n`;

it('shows the server and its buckets with their size', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '2.10.3', about: '1 bucket' });
  const { database } = await plugin.collect('buckets');
  expect(database).toMatchObject([
    { id: 'server', state: 'online', version: '2.10.3', size: 1520 },
    { id: 'b1', name: 'sensors', size: 1500, state: 'online' },
  ]);
  expect(Math.abs(Date.now() - 3_600_500 - database![0].startedAt)).toBeLessThan(61_000);
});

it('works without the page with measurements, and sees when it is ill', async () => {
  await using plugin = await open({
    'GET /metrics': reply(403),
    'GET /health': reply(503, { name: 'influxdb', status: 'fail' }),
  });
  const { database } = await plugin.collect('buckets');
  expect(database).toMatchObject([{ state: 'offline' }, { state: 'offline' }]);
  expect(database![1]).not.toHaveProperty('size');
});

it('reads all pages of buckets', async () => {
  const many = (from: number, count: number) => ({
    buckets: Array.from({ length: count }, (_, at) => bucket(`b${from + at}`, `bucket ${from + at}`)),
  });
  await using plugin = await open({
    [BUCKETS]: many(0, 100),
    'GET /api/v2/buckets?limit=100&offset=100': many(100, 5),
  });
  expect(await plugin.test()).toMatchObject({ about: '105 buckets' });
});

it('shows tasks with their last run', async () => {
  const task = (id: string, more: object) => ({ id, orgID: 'org1', name: id, status: 'active', ...more });
  await using plugin = await open({
    'GET /api/v2/tasks?limit=500': {
      tasks: [
        task('good', { every: '1h30m', lastRunStatus: 'success', latestCompleted: '2027-01-01T10:00:00Z' }),
        task('bad', { cron: '0 4 * * *', lastRunStatus: 'failed', lastRunError: 'could not find bucket "nothing"' }),
        task('off', { status: 'inactive', latestCompleted: '2027-01-01T10:00:00Z' }),
      ],
    },
  });
  const { job } = await plugin.collect('tasks');
  expect(job).toMatchObject([
    { state: 'succeeded', every: 5_400_000, lastAt: Date.UTC(2027, 0, 1, 10) },
    { state: 'failed', schedule: '0 4 * * *', problem: 'could not find bucket "nothing"' },
    { state: 'scheduled', enabled: false },
  ]);
  expect(job![2]).not.toHaveProperty('lastAt');
  expect([everyOf('1d'), everyOf('1mo'), everyOf('')]).toEqual([86_400_000, undefined, undefined]);
});

it('shows own queries, and says which one is wrong', async () => {
  await using plugin = await open(
    {
      [QUERY]: ({ body }: { body?: unknown }) => {
        const query = String(body);
        if (query === 'one')
          return csv(',result,table,_time,_value,place', ',_result,0,x,5,roof', ',_result,0,y,7,roof');
        if (query === 'two')
          return csv(',result,table,_value,room', ',_result,0,20.5,"Living, room"', ',_result,1,18,Attic');
        if (query === 'none') return '\r\n';
        return reply(400, { code: 'invalid', message: 'compilation failed: missing property value' });
      },
    },
    [
      { name: 'Solar', query: 'one', unit: 'W' },
      { name: 'Heat', query: 'two' },
      { name: 'None', query: 'none' },
      { name: 'Wrong', query: 'from(bucket:' },
    ],
  );
  const { stat, issue } = await plugin.collect('queries');
  expect(stat).toMatchObject([
    { id: 'query/Solar', name: 'Solar', value: 7, unit: 'W' },
    { id: 'query/Heat/Living, room', name: 'Heat Living, room', value: 20.5 },
    { name: 'Heat Attic', value: 18 },
  ]);
  expect(issue).toMatchObject([
    { name: 'Query Wrong does not work', why: 'compilation failed: missing property value' },
  ]);
});

it('asks nothing without own queries', async () => {
  await using plugin = await open();
  const { stat, issue } = await plugin.collect('queries');
  expect([stat ?? [], issue ?? [], plugin.sent]).toEqual([[], [], []]);
});

it('reads tables with quotes, several heads and errors inside', () => {
  expect(readCsv('a,"b ""c"", d"\r\ne,f')).toEqual([
    ['a', 'b "c", d'],
    ['e', 'f'],
  ]);
  const two = `${csv(',result,table,_value', ',a,0,1')}${csv(',result,table,_value,x', ',b,0,2,y')}`;
  expect(lastValues(two)).toEqual([
    { labels: {}, value: 1 },
    { labels: { x: 'y' }, value: 2 },
  ]);
  expect(() => lastValues(csv('error,reference', 'it broke,1'))).toThrow('it broke');
  expect(lastValues(csv(',result,table,_value', ',a,0,text'))).toEqual([]);
});

it('says what is wrong', async () => {
  await using locked = await open({ [BUCKETS]: reply(401, { message: 'unauthorized access' }) });
  await expect(locked.test()).rejects.toMatchObject({ code: 'login' });
  await using old = await open({ 'GET /health': { name: 'influxdb', status: 'pass', version: '1.8.10' } });
  await expect(old.test()).rejects.toThrow('This is not InfluxDB 2');
  await using other = await open({ 'GET /health': '<html></html>', [BUCKETS]: '<html></html>' });
  await expect(other.test()).rejects.toThrow('There is no InfluxDB 2 at this address');
});
