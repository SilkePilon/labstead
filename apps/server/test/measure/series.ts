import { mkdirSync, rmSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../../src/db/index.ts';
import { Chart } from '../../src/series/chart.ts';
import { DAY, HOUR, MINUTE, SECOND } from '../../src/series/grid.ts';
import { HistoryStore, migrations } from '../../src/series/store.ts';

const [amount = '250', length = '32', every = '60'] = process.argv.slice(2);
const count = Number(amount);
const days = Number(length);
const folder = join(homedir(), '.cache/labstead/measure-series');
rmSync(folder, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });
const path = join(folder, 'series.db');

const before = process.memoryUsage();
const db = openDb(path);
db.migrate(migrations);
const store = new HistoryStore(db, { isCounter: (_, field) => field === 'restarts', keepOf: () => 730 });
const shapes = [
  [
    'cpu',
    (t: number, i: number, old: number) =>
      Math.max(0, Math.min(100, old + (20 + 15 * Math.sin(t / 7e6 + i) - old) * 0.2 + (Math.random() - 0.5) * 12)),
  ],
  [
    'memory',
    (_: number, i: number, old: number) =>
      Math.round(Math.max(1e8, (old || 2e9 + i * 1e7) + (Math.random() - 0.5) * 2e7)),
  ],
  ['temperature', (t: number, i: number) => Math.round((48 + 6 * Math.sin(t / 2e7 + i) + Math.random() * 2) * 10) / 10],
  ['download', () => Math.random() ** 8 * 1e8],
  ['disk', (_: number, i: number, old: number) => (old || 4e11 + i * 1e9) + Math.round(Math.random() * 1e5)],
  ['restarts', (_: number, __: number, old: number) => (Math.random() < 0.0002 ? old + 1 : old)],
  ['up', () => 100],
  ['response', () => 12 + Math.random() ** 4 * 200],
] as const;
const samples = Array.from({ length: count }, (_, i) => ({
  kind: 'thing',
  id: `thing-${Math.floor(i / shapes.length)}`,
  field: shapes[i % shapes.length]![0],
  value: 0,
}));

const end = Date.now();
const start = Math.floor((end - days * DAY) / DAY) * DAY;
let points = 0;
let written = 0;
let longestFlush = 0;
let longestPiece = 0;
let busy = 0;
let adding = 0;
let flushed = start;
for (let time = start; time < end; time += Number(every) * SECOND) {
  for (const [i, sample] of samples.entries()) sample.value = shapes[i % shapes.length]![1](time, i, sample.value);
  const at = performance.now();
  store.add(time, samples);
  adding += performance.now() - at;
  points += count;
  if (time - flushed < 5 * MINUTE) continue;
  flushed = time;
  const from = performance.now();
  store.flush();
  const done = performance.now();
  longestFlush = Math.max(longestFlush, done - from);
  let mark = done;
  for (const _ of store.chores(time)) {
    longestPiece = Math.max(longestPiece, performance.now() - mark);
    mark = performance.now();
  }
  busy += performance.now() - from;
  written++;
}
store.flush();
db.raw.exec('PRAGMA wal_checkpoint(TRUNCATE)');
const sizes = ['series_fine', 'series_middle', 'series_coarse', 'series_hours', 'series_journal'].map((table) => {
  const { n, bytes } = db.get<{ n: number; bytes: number }>(
    `SELECT count(*) AS n, coalesce(sum(length(data)), 0) AS bytes FROM ${table}`,
  )!;
  return { table, rows: n, kilobytes: Math.round(bytes / 1000), perRow: Math.round(bytes / Math.max(1, n)) };
});
console.table(sizes);
console.log(
  'bytes per point, fine',
  (sizes[0]!.perRow / ((2 * HOUR) / (Number(every) * SECOND))).toFixed(2),
  'five minutes',
  (sizes[1]!.perRow / 288).toFixed(2),
  'for low, mean and high',
);

const read = (name: string, range: number) => {
  const times = Array.from({ length: 9 }, () => {
    const from = performance.now();
    for (const sample of samples.slice(0, 30)) {
      const chart = new Chart(end - range, end, 140);
      store.scan(sample, chart.start, end, chart.detail, chart.add);
      chart.points();
    }
    return performance.now() - from;
  });
  console.log(
    `read 30 series, ${name}`,
    'first',
    times[0]!.toFixed(1),
    'ms, middle',
    times.sort((a, b) => a - b)[4]!.toFixed(1),
    'ms',
  );
};
read('hour', HOUR);
read('day', DAY);
read('week', 7 * DAY);
read('90 days', 90 * DAY);

globalThis.gc?.();
const after = process.memoryUsage();
const passed = (end - start) / DAY;
console.log({
  series: count,
  days,
  points,
  fileMegabytes: Math.round(statSync(path).size / 1e5) / 10,
  windowMegabytes: Math.round(store.window.bytes / 1e4) / 100,
  memoryMegabytes: Math.round((after.rss - before.rss) / 1e6),
  heapMegabytes: Math.round((after.heapUsed - before.heapUsed) / 1e5) / 10,
  nanosecondsPerSample: Math.round((adding / points) * 1e6),
  longestFlushMs: Math.round(longestFlush * 10) / 10,
  longestPieceMs: Math.round(longestPiece * 10) / 10,
  cpuSecondsPerDay: Math.round(((adding + busy) / 1000 / passed) * 100) / 100,
  flushes: written,
});
db.close();
rmSync(folder, { recursive: true });
