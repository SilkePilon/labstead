import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Browser, BrowserContextOptions, Page } from '@playwright/test';
import { standardKinds } from '../../packages/sdk/src/index.ts';
import { type Measured, measure } from './measure.ts';

const root = resolve(import.meta.dirname, '../..');

export const screens: Record<string, BrowserContextOptions> = {
  small: { viewport: { width: 1443, height: 763 }, deviceScaleFactor: 1.33 },
  laptop: { viewport: { width: 1440, height: 900 } },
  desktop: { viewport: { width: 1920, height: 1015 }, deviceScaleFactor: 1.33 },
  tablet: { viewport: { width: 834, height: 1112 }, hasTouch: true },
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
};

type Entry = { id: string; name?: string } & Record<string, unknown>;
export interface Walk {
  address: string;
  screen: string;
  only?: string[];
  shots?: string;
  most?: number;
  share?: [number, number];
  session?: BrowserContextOptions['storageState'];
  say?: (line: string) => void;
}
export interface Report {
  windows: number;
  faults: string[];
}

const namesOfViews = async () => {
  const text = await readFile(join(root, 'apps/web/src/open/views.ts'), 'utf8');
  return [...text.matchAll(/^ {2}(\w+): entry\(/gm)].map(([, name]) => name!);
};

const readLists = (page: Page, topics: string[]) =>
  page.evaluate(async (wanted) => {
    const stop = new AbortController();
    const lists: Record<string, Entry[]> = {};
    const answer = await fetch(`/api/live?topics=${wanted.join(',')}`, { signal: stop.signal });
    const reader = answer.body!.pipeThrough(new TextDecoderStream()).getReader();
    setTimeout(() => stop.abort(), 1500);
    let text = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        text += value;
      }
    } catch {
      stop.abort();
    }
    for (const block of text.split('\n\n'))
      for (const line of block.split('\n')) {
        if (!line.startsWith('data:')) continue;
        try {
          const { topic, set } = JSON.parse(line.slice(5)) as { topic?: string; set?: Entry[] };
          if (topic && Array.isArray(set)) lists[topic] = [...(lists[topic] ?? []), ...set];
        } catch {}
      }
    return lists;
  }, topics);

const different = (items: Entry[], most: number) => {
  const size = (one: Entry) => JSON.stringify(one).length;
  const bySize = [...items].sort((a, b) => size(a) - size(b));
  const byName = [...items].sort((a, b) => (b.name ?? '').length - (a.name ?? '').length);
  return [...new Set([bySize.at(-1), bySize[0], byName[0], ...bySize].flatMap((one) => one?.id ?? []))].slice(0, most);
};

const source: Record<string, string> = {
  nas: 'items:machine',
  variables: 'items:app',
  files: 'items:app',
  plugin: 'plugins',
  fix: 'issues',
  report: 'reports',
  maker: 'made',
};
const alone = new Set(['store', 'plugins', 'space', 'maker', 'import', 'found', 'metric', 'alerts', 'vpn']);

async function addresses(page: Page, most: number) {
  const views = await namesOfViews();
  const kinds = Object.keys(standardKinds);
  const lists = await readLists(page, [
    ...kinds.map((kind) => `items:${kind}`),
    'plugins',
    'issues',
    'reports',
    'made',
  ]);
  const path = (name: string, id: string) => `${name}/${encodeURIComponent(id)}`;
  const found = new Set<string>();
  for (const name of new Set([...views, ...kinds])) {
    const items = lists[source[name] ?? `items:${name}`] ?? [];
    const count = name === 'plugin' ? most * 2 : ['app', 'machine', 'fix'].includes(name) ? most + 1 : most;
    for (const id of different(items, count)) found.add(path(name, id));
    if (
      views.includes(name) &&
      (!items.length || alone.has(name)) &&
      !['plugin', 'app', 'terminal', 'list'].includes(name)
    )
      found.add(name);
  }
  for (const metric of ['processor', 'memory', 'storage', 'temperature', 'network']) found.add(path('metric', metric));
  const [app] = different(lists['items:app'] ?? [], 1);
  if (app) found.add(path('terminal', `app/${app}`));
  return [...found];
}

const settled = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) => {
        const start = performance.now();
        let since = start;
        let last = '';
        const look = () => {
          const sheet = [...document.querySelectorAll<HTMLElement>('.sheet')].at(-1);
          const body = sheet?.querySelector('.view-body');
          const now = `${sheet?.offsetHeight} ${sheet?.offsetTop} ${body?.scrollHeight} ${body?.childElementCount}`;
          const time = performance.now();
          if (now !== last) since = time;
          last = now;
          if ((body && !body.hasAttribute('aria-busy') && time - since > 170) || time - start > 4000) done();
          else setTimeout(look, 30);
        };
        look();
      }),
  );

export async function walkWindows(browser: Browser, walk: Walk): Promise<Report> {
  const { address, screen, only, shots, most = 3, share: [part, parts] = [0, 1], say = () => {} } = walk;
  const context = await browser.newContext({
    ...screens[screen],
    reducedMotion: 'reduce',
    ...(walk.session && { storageState: walk.session }),
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const report: Report = { windows: 0, faults: [] };
  let here = '';
  const tell = (fault: string) => {
    report.faults.push(`${screen} ${here}: ${fault}`);
    say(`${screen} ${here}: ${fault}`);
  };
  page.on('pageerror', (error) => tell(`page error: ${error.message}`));
  await page.goto(address);
  await page.locator('.grid').waitFor();
  await page.addStyleTag({ content: '.glow { display: none !important } .grid > * { display: none !important }' });
  const home = await page.evaluate(() => location.hash.slice(1).split('/')[0] || 'home');
  const all = (await addresses(page, most))
    .filter((one) => !only || only.some((name) => one.split('/')[0] === name))
    .filter((_, i) => i % parts === part);
  const line = await context.newCDPSession(page);
  const shoot = async (file: string) => {
    const { data } = await line.send('Page.captureScreenshot', { format: 'png' });
    await writeFile(file, Buffer.from(data, 'base64'));
  };
  const check = async (place: string, before?: Measured | null) => {
    here = place;
    await settled(page);
    const now = await page.evaluate(measure);
    report.windows++;
    if (!now && /^search$/.test(place)) return null;
    if (!now) {
      tell('did not open');
      return null;
    }
    for (const fault of now.faults) tell(fault);
    if (before && before.top !== now.top) tell(`the top edge moved from ${before.top} to ${now.top}`);
    if (shots) await shoot(join(shots, `${screen}-${place.replace(/[^\w-]+/g, '_')}.png`));
    return now;
  };
  const press = async (place: string, buttons: string, limit: number, first: Measured | null) => {
    let before = first;
    const count = Math.min(limit, await page.locator(buttons).count());
    for (let i = 0; i < count; i++) {
      const button = page.locator(buttons).nth(i);
      const name = ((await button.textContent().catch(() => '')) ?? '').trim();
      if (await button.isDisabled().catch(() => true)) continue;
      await button.click({ timeout: 2000 }).catch(() => {});
      before = (await check(`${place} > ${name.slice(0, 24)}`, before)) ?? before;
      if (screens[screen]!.isMobile)
        await page
          .locator('.up-back')
          .click({ timeout: 300 })
          .catch(() => {});
    }
  };
  for (const one of all) {
    try {
      await page.evaluate((hash) => {
        location.hash = hash;
      }, `#${home}/${one}`);
      const first = await check(one);
      if (first) {
        await press(one, '.sheet .view-bar .tabs button', 8, first);
        await press(one, '.sheet-access .up-list .up-line', 7, first);
      }
    } catch (error) {
      tell(`stopped: ${(error as Error).message.split('\n')[0]}`);
    }
    await page.evaluate(() => {
      location.hash = location.hash.split('/')[0]!;
    });
    await page
      .locator('.sheet')
      .waitFor({ state: 'detached', timeout: 3000 })
      .catch(() => page.goto(address));
  }
  await context.close();
  return report;
}
