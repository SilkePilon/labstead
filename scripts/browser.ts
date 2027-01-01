import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, rm } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { parseArgs } from 'node:util';
import { findChromium } from './browser/chromium.ts';
import { listParts, type Part } from './browser/parts.ts';
import { inRoot, Missing } from './lib/paths.ts';
import { isFree } from './lib/ports.ts';
import { line, paint, seconds } from './lib/print.ts';

const usage = `pnpm browser [name ...] [--at-once 2] [--list]

Checks the built site in a browser, every part on its own. A name is a part such
as "site/windows" or a group such as "updates". A part that fails runs once more
alone at the end, because a busy computer can be too slow for it. Build the site
first with "pnpm build".`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    'at-once': { type: 'string', default: String(Math.min(2, availableParallelism())) },
    list: { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
});
if (values.help) {
  line(usage);
  process.exit(0);
}
const LIMIT_MS = 150_000;
const PORTS = 12;
const all = await listParts();
const wanted = all.filter(
  ({ name }) => positionals.length === 0 || positionals.some((one) => name === one || name.startsWith(`${one}/`)),
);
if (values.list || wanted.length === 0) {
  line(all.map(({ name }) => name).join('\n'));
  process.exit(values.list ? 0 : 2);
}
if (!existsSync(inRoot('apps/web/out/index.html'))) throw new Missing('The site is not built. Run "pnpm build" first');

const chromium = findChromium();
const copy = `.next-browser-${process.pid}`;
await cp(inRoot('apps/web/out'), inRoot('apps/web', copy), { recursive: true });
const running = new Set<number>();

let next = 8200 + (process.pid % 100) * PORTS;
const freePorts = async () => {
  for (;;) {
    const first = next;
    next = next + PORTS > 11_000 ? 8200 : next + PORTS;
    const free = await Promise.all(Array.from({ length: PORTS }, (_, at) => isFree(first + at)));
    if (free.every(Boolean)) return first;
  }
};
interface Result {
  part: Part;
  ok: boolean;
  ms: number;
  output: string;
}
const check = async (part: Part): Promise<Result> => {
  const start = performance.now();
  const port = await freePorts();
  const child = spawn('node', [part.file, part.part], {
    cwd: inRoot('apps/web'),
    env: { ...process.env, PORT: String(port), DIST: copy, ...(chromium ? { CHROMIUM: chromium } : {}) },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  running.add(child.pid!);
  let output = '';
  for (const stream of [child.stdout, child.stderr])
    stream.setEncoding('utf8').on('data', (text: string) => {
      output += text;
    });
  const timer = setTimeout(() => {
    output += `\nFAIL stopped after ${LIMIT_MS / 1000} seconds`;
    stopGroup(child.pid!);
  }, LIMIT_MS);
  const code = await new Promise<number | null>((done) => child.on('close', done));
  clearTimeout(timer);
  running.delete(child.pid!);
  return { part, ok: code === 0, ms: performance.now() - start, output };
};
const stopGroup = (pid: number) => {
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {}
};
const tidy = () => rm(inRoot('apps/web', copy), { recursive: true, force: true });
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, () => {
    for (const pid of running) stopGroup(pid);
    void tidy().finally(() => process.exit(1));
  });

const tell = ({ part, ok, ms, output }: Result) => {
  line(`${ok ? paint('green', 'ok  ') : paint('red', 'FAIL')}  ${part.name.padEnd(20)} ${seconds(ms)}`);
  if (ok) return;
  const faults = output.split('\n').filter((text) => /^FAIL|Error/.test(text));
  line((faults.length > 0 ? faults : output.trim().split('\n').slice(-8)).map((text) => `      ${text}`).join('\n'));
};
const runAll = async (parts: Part[], atOnce: number) => {
  const waiting = [...parts];
  const results: Result[] = [];
  const work = async () => {
    for (let part = waiting.shift(); part; part = waiting.shift()) {
      const result = await check(part);
      tell(result);
      results.push(result);
    }
  };
  await Promise.all(Array.from({ length: atOnce }, work));
  return results;
};

const start = performance.now();
const atOnce = Math.min(2, Math.max(1, Number(values['at-once']) || 1));
const first = await runAll(wanted, atOnce);
const again = first.filter(({ ok }) => !ok).map(({ part }) => part);
if (again.length > 0) line('\nOnce more, one at a time');
const second = await runAll(again, 1);
await tidy();
const broken = second.filter(({ ok }) => !ok);
const slow = second.filter(({ ok }) => ok).map(({ part }) => part.name);
line(`\n${wanted.length - broken.length} of ${wanted.length} parts pass, ${seconds(performance.now() - start)}`);
if (slow.length > 0) line(`Only on the second try: ${slow.join(', ')}`);
process.exit(broken.length > 0 ? 1 : 0);
