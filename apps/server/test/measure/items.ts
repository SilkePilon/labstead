import { createLab } from '../items/lab.ts';

const MB = 2 ** 20;
const names = (count: number, name: string) => Array.from({ length: count }, (_, index) => `${name}-${index}`);
const lab = createLab();
const connections = names(20, 'docker');
const round = (tick: number) => {
  for (const [host, connection] of connections.entries()) {
    const machines = names(3, `machine-${host}`).map((id, index) => ({
      ...{
        id,
        name: id,
        state: 'online',
        type: 'physical',
        cpu: (tick * 7 + index) % 100,
        memoryUsed: 1e9 + tick * 1e6,
      },
      ...{
        memorySize: 8e9,
        machineId: `${host}aaaa${index}bbbb`,
        hostnames: [id],
        ips: [`192.168.${host}.${index + 1}`],
      },
    }));
    const apps = names(15, `app-${host}`).map((id, index) => ({
      ...{
        id,
        name: id,
        state: 'running',
        cpu: (tick % 9) / 10,
        memory: 1e8 + tick * 1e5,
        machines: [machines[index % 3]!.id],
      },
      addresses: [`192.168.${host}.1:${8000 + index}`, `${id}:80`],
    }));
    const parts = names(30, `part-${host}`).map((id, index) => ({
      ...{
        id,
        name: id,
        type: 'container',
        state: 'running',
        cpu: (tick % 7) / 10,
        memory: 5e7 + tick * 1e4,
        restarts: 0,
      },
      ...{
        app: apps[index % 15]!.id,
        machine: machines[index % 3]!.id,
        ports: [{ inside: 80, outside: 9000 + index }],
      },
    }));
    const rest = names(51, `check-${host}`).map((id, index) => ({
      ...{
        id,
        name: id,
        state: 'running',
        up: 100,
        responseTime: 20 + (tick % 5),
        target: `http://192.168.${host}.1:${8000 + (index % 15)}`,
      },
    }));
    const volumes = names(51, `volume-${host}`).map((id) => ({
      id,
      name: id,
      state: 'healthy',
      used: 1e9 + tick * 1e5,
      size: 1e10,
    }));
    lab.items.apply({
      ...{ plugin: 'docker', connection, collector: 'main', details: false },
      items: JSON.parse(JSON.stringify({ machine: machines, app: apps, part: parts, check: rest, volume: volumes })),
    });
    lab.items.flush();
  }
};
globalThis.gc?.();
const empty = process.memoryUsage().heapUsed;
for (const connection of connections) lab.connect(connection);
const first = performance.now();
round(0);
const start = performance.now() - first;
const count = lab.items.kinds().reduce((sum, { id }) => sum + lab.items.all(id).length, 0);
for (let tick = 1; tick <= 20; tick++) round(tick);
lab.events.length = 0;
lab.samples.length = 0;
const before = process.cpuUsage();
const ROUNDS = 40;
for (let tick = 21; tick < 21 + ROUNDS; tick++) {
  round(tick);
  lab.events.length = 0;
  lab.samples.length = 0;
  lab.core.puts.length = 0;
}
const { user, system } = process.cpuUsage(before);
const perRound = (user + system) / 1000 / ROUNDS;
globalThis.gc?.();
const used = (process.memoryUsage().heapUsed - empty) / MB;
console.log({
  items: count,
  firstMs: Math.round(start),
  roundMs: +perRound.toFixed(1),
  cpuPercentEvery15s: +((perRound / 15_000) * 100).toFixed(2),
  heapMb: +used.toFixed(1),
});
process.exit(0);
