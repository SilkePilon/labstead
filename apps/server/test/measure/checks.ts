import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createChecks } from '../../src/checks/index.ts';
import { fakeCore } from '../fake-core.ts';

const SECONDS = 35;
const APPS = 150;
const server = createServer((_, answer) => answer.end('x'));
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address() as AddressInfo;
const core = fakeCore();
let answers = 0;
core.bus.on('items', ({ kind }) => {
  if (kind === 'check') answers++;
});
core.config.offline = true;
globalThis.gc?.();
const before = process.memoryUsage();
const checks = createChecks(core, { certificate: async () => null });
checks.module.start!(core);
core.put(
  'app',
  Array.from({ length: APPS }, (_, i) => ({ id: `app-${i}`, state: 'running', addresses: [`127.0.0.1:${port}`] })),
);
const cpu = process.cpuUsage();
setTimeout(() => {
  const { user, system } = process.cpuUsage(cpu);
  globalThis.gc?.();
  const after = process.memoryUsage();
  console.log({
    apps: APPS,
    answers,
    percentOfCpuWithTestServer: Math.round(((user + system) / 1e6 / SECONDS) * 1e4) / 100,
    heapMegabytes: Math.round((after.heapUsed - before.heapUsed) / 1e5) / 10,
  });
  process.exit(0);
}, SECONDS * 1000);
