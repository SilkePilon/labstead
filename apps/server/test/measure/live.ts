import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { itemOf } from '../kit/parts.ts';
import { Stream, startTest } from '../kit/server.ts';

const CLIENTS = 20;
const ITEMS = 300;
const ROUNDS = 10;
const server = await startTest({ LABSTEAD_LOG: 'warn' });
const owner = await server.owner();
const make = (round: number) =>
  Array.from({ length: ITEMS }, (_, at) =>
    itemOf('app', `app-${at}`, {
      name: `App ${at}`,
      state: 'running',
      cpu: Math.random() * 100,
      memory: round * 1e6 + at,
      image: `registry.example.com/app-${at}:1.2.${round}`,
      link: `https://app-${at}.home.example`,
      machine: 'mini',
      seen: Date.now(),
    } as never),
  );
server.items.put(...make(0));
const memory = () => Math.round(process.memoryUsage().rss / 1e6);
const before = memory();
const streams = await Promise.all(Array.from({ length: CLIENTS }, () => Stream.open(owner, ['items:app'])));
await Promise.all(streams.map((stream) => stream.until((message) => message.reset)));
const delay = monitorEventLoopDelay({ resolution: 5 });
delay.enable();
const cpu = process.cpuUsage();
const from = performance.now();
const times: number[] = [];
const put: number[] = [];
for (let round = 1; round <= ROUNDS; round++) {
  const start = performance.now();
  const items = make(round);
  const sent = performance.now();
  server.items.put(...items);
  put.push(performance.now() - sent);
  await Promise.all(
    streams.map((stream) =>
      stream.until((message) => message.set?.some((item: { memory: number }) => item.memory === round * 1e6)),
    ),
  );
  times.push(performance.now() - sent);
  for (const stream of streams) stream.messages.length = 0;
  await new Promise((done) => setTimeout(done, Math.max(0, 2000 - (performance.now() - start))));
}
const used = process.cpuUsage(cpu);
const seconds = (performance.now() - from) / 1000;
const middle = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]!.toFixed(1);
console.log({
  clients: CLIENTS,
  items: ITEMS,
  'put ms (median)': middle(put),
  'until all clients have it, ms (median)': middle(times),
  'cpu of server and all clients, %': (((used.user + used.system) / 1e6 / seconds) * 100).toFixed(1),
  'event loop delay p99 ms': (delay.percentile(99) / 1e6).toFixed(1),
  'MB per client in 2 s': (streams[0]!.bytes / ROUNDS / 1e6).toFixed(3),
  'memory MB before and after, clients included': [before, memory()],
});
await server.clean();
process.exit(0);
