import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { openBrowser } from './lib/browser.ts';
import { inRoot, shortPath } from './lib/paths.ts';
import { line, size, table } from './lib/print.ts';
import { type Shot, screens, shots } from './shots/list.ts';
import { openSaver } from './shots/save.ts';
import { type Running, startDemo, startScripted, startSetup } from './shots/start.ts';

const usage = `node scripts/shots.ts [--from dist] [--out .github/media] [--only home,app] [--time 2027-01-16T20:30:00+01:00]

Takes the pictures of the README and the documentation from a finished build,
always with the same made-up home at the same moment. Run "pnpm build" first.
CHROMIUM is the path of a browser, when Playwright has none.`;

const { values } = parseArgs({
  options: {
    from: { type: 'string', default: inRoot('dist') },
    out: { type: 'string', default: inRoot('.github/media') },
    only: { type: 'string' },
    time: { type: 'string', default: '2027-01-16T20:30:00+01:00' },
    help: { type: 'boolean', default: false },
  },
});
if (values.help) {
  line(usage);
  process.exit(0);
}

const SETTLE_MS = 4000;
const AT_ONCE = 3;
const picture = { quality: 0.9, radius: 28 };
const time = Date.parse(values.time);
const folder = resolve(values.from);
const out = resolve(values.out);
const names = values.only?.split(',');
const wanted = shots.filter(({ name }) => !names || names.includes(name));
if (wanted.length === 0) throw new Error(`Choose from ${shots.map(({ name }) => name).join(', ')}`);

const starters = { demo: startDemo, setup: startSetup, scripted: startScripted };
const running = new Map<string, Running>();
const draft = await mkdtemp(join(tmpdir(), 'labstead-pictures-'));
const browser = await openBrowser();
const done: string[][] = [];
const faults: string[] = [];

try {
  await mkdir(out, { recursive: true });
  const save = await openSaver(browser);
  for (const from of new Set(wanted.map((shot) => shot.from))) running.set(from, await starters[from](folder, time));
  await new Promise((ready) => setTimeout(ready, SETTLE_MS));
  const take = async ({ name, from, open, screen, steps }: Shot) => {
    const phone = screen === 'phone';
    const context = await browser.newContext({
      viewport: screens[screen],
      deviceScaleFactor: 2,
      isMobile: phone,
      hasTouch: phone,
      reducedMotion: 'reduce',
      colorScheme: 'dark',
      locale: 'en-US',
      timezoneId: 'Europe/Amsterdam',
    });
    await context.addInitScript({ content: `globalThis.SHOT_TIME = ${time + SETTLE_MS};` });
    await context.addInitScript({ path: inRoot('scripts/shots/clock.js') });
    const page = await context.newPage();
    page.on('pageerror', (error) => faults.push(`${name}: ${error.message}`));
    await page.goto(`${running.get(from)!.address}/${open}`);
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => undefined);
    await page.waitForTimeout(SETTLE_MS / 2);
    await steps?.(page);
    await page.waitForTimeout(500);
    const raw = join(draft, `${name}.png`);
    await page.screenshot({ path: raw });
    await context.close();
    const to = join(out, `${name}.webp`);
    done.push([shortPath(to), size(await save(raw, to, picture))]);
  };
  const queue = [...wanted];
  const work = async () => {
    for (let shot = queue.shift(); shot; shot = queue.shift()) await take(shot);
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
} finally {
  await browser.close();
  await Promise.all([...running.values()].map((one) => one.stop()));
  await rm(draft, { recursive: true, force: true });
}

table(done.sort(([a], [b]) => (a! < b! ? -1 : 1)));
for (const fault of new Set(faults)) line(fault);
if (faults.length > 0) process.exitCode = 1;
