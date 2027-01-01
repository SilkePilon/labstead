import { parseArgs } from 'node:util';
import { line, paint, seconds, size, table } from './lib/print.ts';
import { openClients } from './smoke/clients.ts';
import { startBuild, startImage } from './smoke/start.ts';

const usage = `pnpm smoke [--image labstead] [--clients 4] [--seconds 30] [--budget 200] [--emulator file]

Starts the demo with one processor and a memory limit, opens it with a few
clients, and fails when it does not start, stops, or needs more memory than the
budget in MB. An image gets 300 MB at most, as on a small computer. Without --image it runs dist/main.js without a limit and only shows the memory.

An image for another processor runs through --emulator, a static qemu program
such as /usr/bin/buildkit-qemu-aarch64 from the image moby/buildkit.`;

const { values } = parseArgs({
  options: {
    image: { type: 'string' },
    emulator: { type: 'string' },
    clients: { type: 'string', default: '4' },
    seconds: { type: 'string', default: '30' },
    budget: { type: 'string', default: '200' },
    help: { type: 'boolean', default: false },
  },
});
if (values.help) {
  line(usage);
  process.exit(0);
}

const budget = Number(values.budget) * 1e6;
const began = performance.now();
const target = values.image
  ? await startImage(values.image, { memory: Math.max(300e6, budget), emulator: values.emulator })
  : await startBuild();
const faults: string[] = [];
const samples: { used: number; cached: number }[] = [];

try {
  await target.ready(values.emulator ? 120_000 : 60_000);
  const startTime = performance.now() - began;
  const idle = await target.memory();
  const clients = await openClients(target.address, Number(values.clients));
  const end = Date.now() + Number(values.seconds) * 1000;
  while (Date.now() < end) {
    await new Promise((done) => setTimeout(done, 1000));
    samples.push(await target.memory());
  }
  const seen = clients.close();
  await new Promise((done) => setTimeout(done, 5000));
  const quiet = await target.memory();
  faults.push(...clients.faults);
  if (seen.messages === 0) faults.push('No live data arrived');
  if (seen.apps === 0) faults.push('The demo shows no apps');

  const most = Math.max(idle.used, quiet.used, ...samples.map(({ used }) => used));
  if (values.image && most > budget) faults.push(`It used ${size(most)} and the budget is ${size(budget)}`);
  table([
    ['Started in', seconds(startTime)],
    ['Memory at the start', size(idle.used)],
    [`Memory with ${values.clients} clients, highest`, size(most)],
    [`Memory with ${values.clients} clients, at the end`, size(samples.at(-1)!.used)],
    ['Memory after they left', size(quiet.used)],
    ['Apps in the demo', String(seen.apps)],
    ['Requests', String(seen.requests)],
    ['Live messages', String(seen.messages)],
  ]);
} catch (error) {
  faults.push(error instanceof Error ? error.message : String(error));
} finally {
  const { code, ms, log } = await target.stop();
  if (code !== 0) faults.push(`It ended with ${code} when asked to stop`);
  else line(`  Stopped cleanly in ${seconds(ms)}`);
  if (faults.length > 0) line(`\n${log.trim().split('\n').slice(-40).join('\n')}`);
}

for (const fault of new Set(faults)) line(paint('red', fault));
process.exit(faults.length > 0 ? 1 : 0);
