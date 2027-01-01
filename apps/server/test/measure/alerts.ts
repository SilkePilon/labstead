import type { Item } from '@labstead/sdk';
import { createAlerts } from '../../src/alerts/index.ts';
import { fakeCore } from '../fake-core.ts';

const core = fakeCore();
const alerts = createAlerts(core);
(core as { alerts: unknown }).alerts = alerts;
await alerts.module.start!(core);
const machines = Array.from({ length: 20 }, (_, i) => `machine-${i}`);
const apps = (round: number) =>
  Array.from({ length: 300 }, (_, i) => ({
    id: `app-${i}`,
    state: (i + round) % 50 === 0 ? 'down' : 'running',
    machines: [machines[i % 20]],
    cpu: Math.random(),
    memory: Math.random() * 1e9,
  }));
const parts = Array.from({ length: 600 }, (_, i) => ({ id: `part-${i}`, app: `app-${i % 300}`, state: 'running' }));
const volumes = Array.from({ length: 200 }, (_, i) => ({ id: `volume-${i}`, state: 'healthy', used: 5e9, size: 1e10 }));
globalThis.gc?.();
const before = process.memoryUsage().heapUsed;
const ROUNDS = 200;
const from = performance.now();
for (let round = 0; round < ROUNDS; round++) {
  core.put(
    'machine',
    machines.map((id) => ({ id, state: 'online', cpu: 10, memoryUsed: 1, memorySize: 10, diskUsed: 1, diskSize: 10 })),
  );
  core.put('app', apps(round) as unknown as Record<string, unknown>[]);
  core.put('part', parts);
  core.put('volume', volumes as unknown as Item[] as never);
}
const spent = performance.now() - from;
globalThis.gc?.();
console.log({
  items: 20 + 300 + 600 + 200,
  millisecondsPerRound: Math.round((spent / ROUNDS) * 100) / 100,
  percentOfCpuAtOneRoundPer15s: Math.round((spent / ROUNDS / 15_000) * 1e5) / 1000,
  heapMegabytes: Math.round((process.memoryUsage().heapUsed - before) / 1e5) / 10,
});
process.exit(0);
