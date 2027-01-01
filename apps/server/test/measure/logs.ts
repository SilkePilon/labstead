import { createLogs } from '../../src/logs/index.ts';
import { createReader } from '../../src/logs/line.ts';
import { createRead } from '../../src/logs/read.ts';
import { createScan } from '../../src/logs/scan.ts';
import { fakeCore } from '../fake-core.ts';

const APPS = 150;
const LINES = 400;
const ROUNDS = 12;
const shapes = [
  (i: number) =>
    `10.0.0.${i % 250} - - [31/Dec/2026:10:00:00 +0000] "GET /api/items/${i} HTTP/1.1" 200 ${i} "-" "Mozilla/5.0"`,
  (i: number) => `{"level":30,"time":${Date.now()},"msg":"request completed","path":"/x/${i}","took":${i % 90}}`,
  (i: number) => `time="2026-12-31T10:00:00Z" level=info msg="synced" items=${i}`,
  (i: number) => `\u001b[32m2026-12-31 10:00:00.${i % 1000}\u001b[0m INFO 1 --- [main] o.s.Application : tick ${i}`,
  (i: number) => (i % 50 ? `plain line ${i}` : `ERROR job ${i} failed after ${i % 9} s`),
];
const core = fakeCore();
core.plugins.able = (_, id) => ({ plugin: 'docker', connection: 'docker', id });
let clock = Date.now() - 60_000;
core.plugins.stream = async function* () {
  for (let i = 0; i < LINES; i++) yield { time: ++clock, text: shapes[i % shapes.length]!(i) };
} as never;
createLogs(core);
core.put(
  'app',
  Array.from({ length: APPS }, (_, i) => ({ id: `app-${i}`, state: 'running' })),
);
const scan = createScan(core, createRead(core));
await scan.work();
globalThis.gc?.();
const before = process.memoryUsage().heapUsed;
const cpu = process.cpuUsage();
for (let round = 0; round < ROUNDS; round++) await scan.work();
const { user, system } = process.cpuUsage(cpu);
globalThis.gc?.();
const heap = process.memoryUsage().heapUsed - before;
const perRound = (user + system) / 1000 / ROUNDS;
const read = createReader('UTC');
const texts = Array.from({ length: 200_000 }, (_, i) => shapes[i % shapes.length]!(i));
const from = performance.now();
for (const text of texts) read({ text });
console.log({
  apps: APPS,
  linesPerMinute: APPS * LINES,
  cpuMillisecondsPerRound: Math.round(perRound),
  percentOfCpu: Math.round((perRound / 60_000) * 1e5) / 1000,
  microsecondsPerLineReadAlone: Math.round(((performance.now() - from) / texts.length) * 1e5) / 100,
  heapMegabytes: Math.round(heap / 1e5) / 10,
});
process.exit(0);
