import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { type AddressInfo, createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { type Browser, type BrowserContextOptions, chromium, type Page } from '@playwright/test';

const part = process.argv[2] ?? 'windows';
const freePort = async () => {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port: free } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, 'close');
  return free;
};
const port = Number(process.env.PORT) || (await freePort());
const address = `http://127.0.0.1:${port}`;
const servers = new Set<ChildProcess>();
async function serve(...options: string[]) {
  const server = spawn(
    process.execPath,
    [fileURLToPath(new URL('./server.ts', import.meta.url)), '--port', String(port), ...options],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  );
  servers.add(server);
  await once(server.stdout!, 'data');
  return async () => {
    servers.delete(server);
    server.kill();
    await once(server, 'exit');
  };
}

for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.once(signal, () => {
    for (const server of servers) server.kill();
    process.exit(1);
  });

let failed = 0;
const say = (name: string, ok: boolean, more: unknown = '') => {
  if (!ok) failed++;
  console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(more));
};
const expected =
  /Failed to load resource|WebSocket connection to|ERR_CONNECTION_REFUSED|ERR_INCOMPLETE_CHUNKED|ERR_EMPTY_RESPONSE/;
const open = async (browser: Browser, hash = '', options: BrowserContextOptions = {}) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  page.on('pageerror', (error) => say(`page error: ${error.message}`, false));
  page.on(
    'console',
    (message) =>
      message.type() === 'error' &&
      !expected.test(message.text()) &&
      say(`console: ${message.text().slice(0, 300)}`, false),
  );
  await page.goto(`${address}/${hash}`);
  return page;
};
const ready = (page: Page) => page.locator('.grid').waitFor();
const hash = (page: Page) => page.evaluate(() => location.hash);
const settled = (page: Page) => page.locator('.sheet').waitFor({ state: 'detached' });
const until = async (test: () => Promise<boolean>, ms = 6000) => {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    if (await test().catch(() => false)) return true;
    await new Promise((done) => setTimeout(done, 60));
  }
  return false;
};
const order = (page: Page) =>
  page
    .locator('.grid [data-widget]')
    .evaluateAll((tiles) => tiles.map((tile) => (tile as HTMLElement).dataset.widget!));

const MOST_SCRIPT = 400;
async function fits(browser: Browser, home: string, screens: [number, number][]) {
  await serve('--home', home);
  for (const [width, height] of screens) {
    const page = await open(browser, '', { viewport: { width, height } });
    await ready(page);
    await page.waitForTimeout(700);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    say(`${width}: no sideways scrolling`, wide <= 0, wide);
    const cut = await page.evaluate(() =>
      [
        ...document.querySelectorAll<HTMLElement>(
          '.grid h3, .grid .big, .grid .foot span, .grid .aside, .grid .act, .grid .pair, .grid .under, .headline h1, .headline p, .dock button',
        ),
      ]
        .filter((node) => node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).display !== 'inline')
        .map((node) => `${node.closest<HTMLElement>('[data-widget]')?.dataset.widget ?? ''} ${node.textContent}`),
    );
    say(`${width}: no text is cut`, cut.length === 0, cut);
    for (const name of [
      'metric/cpu',
      'machines',
      'apps',
      'uptime',
      'needs',
      ...(home === 'docker' ? ['app/immich', 'machine/mini'] : ['app/qbittorrent', 'machine/castor']),
      'list/part',
      ...(home === 'docker'
        ? [
            'app/jellyfin/logs',
            'app/immich/changes',
            'app/immich/settings',
            'variables/immich',
            'files/immich',
            'store',
            'store/bookstack',
          ]
        : ['app/immich/settings', 'app/qbittorrent/logs']),
    ]) {
      await page.evaluate((to) => void (location.hash = `#home/${to}`), name);
      await page.locator('.sheet').waitFor();
      await page.waitForTimeout(650);
      const box = (await page.locator('.sheet').boundingBox())!;
      const body = await page.locator('.sheet').evaluate((sheet) => ({
        sideways: Math.max(
          0,
          ...[...sheet.querySelectorAll('.view-body:not(.logs-body), .view-foot, .view-head')].map(
            (node) => node.scrollWidth - node.clientWidth,
          ),
        ),
      }));
      say(
        `${width}: ${name} fits`,
        box.x >= 0 &&
          box.x + box.width <= width &&
          box.y >= 0 &&
          box.y + box.height <= height + 1 &&
          body.sideways <= 0,
        { box, body },
      );
      await page.keyboard.press('Escape');
      await settled(page);
    }
    await page.context().close();
  }
}

const parts: Record<string, (browser: Browser) => Promise<void>> = {
  async logs(browser) {
    await serve('--home', 'docker');
    const page = await open(browser, '#home/app/immich/logs');
    const lines = page.locator('.logs-list li[data-key]');
    await lines.first().waitFor();
    const total = () =>
      lines.evaluateAll((rows) =>
        rows.reduce((sum, row) => sum + (Number(row.querySelector('.log-side b')?.textContent?.slice(0, -1)) || 1), 0),
      );
    const before = await total();
    say('an hour of lines', before > 100, before);
    say('repeated lines are counted', (await lines.count()) < before, await lines.count());
    say('new lines arrive', await until(async () => (await total()) > before, 30_000));
    await page.getByRole('button', { name: 'Live' }).click();
    const held = await total();
    await page.waitForTimeout(3000);
    say('pause holds them', (await total()) === held);
    await page.getByLabel('Search logs').fill('session');
    say(
      'search filters and marks',
      await until(
        async () =>
          (await lines.count()) > 0 &&
          (await lines.count()) < held &&
          (await page.locator('.logs-list mark').count()) > 0,
      ),
    );
    await page.getByRole('button', { name: 'Search older lines' }).click();
    say('search goes further back', await until(async () => (await lines.count()) > 60), await lines.count());
    await page.getByRole('button', { name: 'Clear search' }).click();
    const filter = async (run: () => Promise<void>) => {
      await page.locator('.logs-filter').click();
      await run();
      if (await page.getByRole('menu').count()) await page.keyboard.press('Escape');
      await page.getByRole('menu').waitFor({ state: 'detached' });
    };
    await filter(() => page.getByRole('menuitemradio', { name: 'Errors', exact: true }).click());
    say(
      'only errors',
      await until(
        async () =>
          (await page.locator('.logs-list li[data-key]:not(.error)').count()) === 0 && (await lines.count()) > 0,
      ),
    );
    await lines.last().locator('.log-line').click();
    say(
      'an error opens with its stack',
      await until(async () => (await page.locator('.log-facts pre', { hasText: 'afterConnect' }).count()) > 0),
    );
    await page.getByRole('button', { name: 'Hide similar lines' }).first().click();
    say('similar lines can be hidden', await until(async () => (await lines.count()) === 0));
    await filter(async () => {
      await page.getByRole('menuitem', { name: 'Show hidden lines' }).click();
      await page.getByRole('menu').waitFor({ state: 'detached' });
    });
    await filter(() => page.getByRole('menuitemradio', { name: 'All levels' }).click());
    await filter(() => page.getByRole('menuitemcheckbox', { name: 'Raw text' }).click());
    say('raw text shows every line', await until(async () => (await page.locator('.log-raw').count()) >= held));
    await filter(() => page.getByRole('menuitemcheckbox', { name: 'Raw text' }).click());
    await page.locator('.logs-list').evaluate((node) => node.scrollTo(0, node.scrollHeight / 3));
    await page.getByRole('button', { name: 'Jump to latest' }).click();
    say(
      'jump to latest',
      await until(async () =>
        page.locator('.logs-list').evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop < 30),
      ),
    );
  },
  async settings(browser) {
    await serve('--home', 'docker');
    const page = await open(browser, '#home/app/immich/settings');
    await page.getByRole('button', { name: /^Use recommended/ }).click();
    say(
      'the change is listed',
      await until(async () => (await page.locator('.pend-list').textContent())!.includes('Memory')),
    );
    await page.locator('.set-card[aria-label=CPU] [data-value="2"]').click();
    await page.getByRole('button', { name: 'View diff' }).click();
    say(
      'the diff shows the lines of the file',
      await until(async () => (await page.locator('.pend-diff').textContent())!.includes('cpus: 2')),
    );
    await page.getByRole('button', { name: 'Undo CPU' }).click();
    say('one change can be undone', await until(async () => (await page.locator('.pend-list li').count()) === 1));
    await page.locator('.set-card[aria-label=Variables] .act').click();
    await page.getByLabel('Name').fill('NEW_FLAG');
    say(
      'a window does not take over the tab of the one before',
      (await hash(page)) === '#home/variables/immich',
      await hash(page),
    );
    await page.getByLabel('Value').fill('on');
    await page.keyboard.press('Enter');
    say(
      'a variable joins the same change',
      await until(async () => (await page.locator('.pend-list li').count()) === 2),
    );
    await page.getByRole('button', { name: 'Show' }).click();
    say(
      'a secret can be shown',
      await until(async () => (await page.locator('.var-secret').textContent())!.includes('correct-horse')),
    );
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    say('the steps are shown', await until(async () => (await page.locator('.flow').count()) === 1));
    say('the bar leaves when it is done', await until(async () => (await page.locator('.pend').count()) === 0, 12_000));
    await page.goBack();
    say(
      'the new value stays',
      await until(async () =>
        (await page.locator('.set-card[aria-label=Memory] .set-ok').textContent())!.includes('Recommended'),
      ),
    );
    await page.locator('.sheet [data-value=changes]').click();
    say(
      'it is in the list of changes',
      await until(async () => (await page.locator('.trail-list li').nth(0).textContent())!.includes('Settings')),
    );
    const undo = page.getByRole('button', { name: 'Roll back' });
    const before = await undo.count();
    await undo.last().click();
    await page.getByRole('button', { name: 'Confirm' }).click();
    say(
      'a change can be rolled back',
      await until(async () => (await page.getByText('Rolled back').count()) > 0 || (await undo.count()) < before, 8000),
    );
  },
  async pulls(browser) {
    await serve('--home', 'cluster', '--save', 'pull');
    const page = await open(browser, '#home/app/forgejo/settings');
    await page.getByRole('button', { name: '3 replicas' }).click();
    await page.getByRole('button', { name: 'Create pull request' }).click();
    await page.getByRole('button', { name: 'Merge' }).waitFor();
    say('the cards wait while it is open', (await page.locator('.set-board[inert]').count()) === 1);
    const other = await open(browser, '#home/app/forgejo/settings');
    say(
      'others see the same pull request',
      await until(async () => (await other.getByRole('button', { name: 'Merge' }).count()) === 1),
    );
    await page.getByRole('button', { name: 'Close pull request' }).click();
    say(
      'closing keeps the change as a draft',
      await until(async () => (await page.getByRole('button', { name: 'Create pull request' }).count()) === 1),
    );
    await page.getByRole('button', { name: 'Create pull request' }).click();
    await page.getByRole('button', { name: 'Merge' }).click();
    say('merging rolls out', await until(async () => (await page.locator('.flow').count()) === 1));
    say(
      'and ends',
      await until(
        async () =>
          (await page.locator('.pend').count()) === 0 && (await page.locator('.set-board[inert]').count()) === 0,
        14_000,
      ),
    );
    say(
      'with three replicas',
      (await page.locator('.set-card[aria-label=Replicas] [aria-pressed=true]').count()) === 3,
    );
  },
  async files(browser) {
    await serve('--home', 'docker');
    const page = await open(browser, '#home/files/immich');
    const area = page.locator('.edit textarea');
    await area.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('    bad:value');
    say(
      'a fault is shown at its line',
      await until(
        async () =>
          (await page.locator('.edit-numbers [data-fault]').count()) === 1 &&
          (await page.locator('.edit-faults').textContent())!.includes('Line 19'),
      ),
    );
    say('and cannot be saved', await page.getByRole('button', { name: 'Apply', exact: true }).isDisabled());
    for (let i = 0; i < 5; i++) await page.keyboard.press('Backspace');
    await page.keyboard.type(' value');
    say(
      'the fault leaves',
      await until(
        async () =>
          (await page.locator('.edit-faults').count()) === 0 &&
          (await page.getByRole('button', { name: 'Apply', exact: true }).isEnabled()),
      ),
    );
    await page.getByRole('button', { name: 'View diff' }).click();
    say(
      'the diff has lines around it',
      await until(async () => (await page.locator('.pend-diff pre > span').count()) > 0),
    );
    const fits = await page.locator('.edit-text').evaluate((node) => {
      const [pre, text] = [node.querySelector('pre')!, node.querySelector('textarea')!];
      return {
        wide: text.scrollWidth - text.clientWidth,
        high: text.scrollHeight - text.clientHeight,
        pre: pre.getBoundingClientRect().height,
      };
    });
    say('the caret and the colored text stay together', fits.wide <= 1 && fits.high <= 1, fits);
    await page.evaluate(() => {
      const seen: string[] = [];
      const read = () => {
        const next = document.querySelector('.pend .flow')
          ? 'steps'
          : document.querySelector('.pend')
            ? 'buttons'
            : 'none';
        if (seen.at(-1) !== next) seen.push(next);
      };
      new MutationObserver(read).observe(document.body, { childList: true, subtree: true });
      Object.assign(window, { seen });
    });
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    say(
      'saving ends and empties the bar',
      await until(async () => (await page.locator('.pend').count()) === 0, 25_000),
      await page.locator('.pend').allTextContents(),
    );
    const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen.join(' '));
    say('and never jumps back to its buttons', /^(buttons )?steps none$/.test(seen), seen);
    say('the file holds the new line', (await area.inputValue()).includes('bad: value'));
    await page.getByRole('button', { name: '.env' }).click();
    say(
      'hidden values are named',
      await until(async () => (await page.locator('.view-actions').textContent())!.includes('1 hidden value')),
    );
  },
  async shell(browser) {
    const stop = await serve('--home', 'docker');
    const page = await open(browser, '#home/terminal/app%2Fimmich');
    const text = () => page.locator('.xterm-rows').textContent();
    say('the terminal opens', await until(async () => (await text())!.includes('root@immich')));
    await page.keyboard.type('size');
    await page.keyboard.press('Enter');
    say('the size is known', await until(async () => /\d+ columns/.test((await text())!)), await text());
    await page.setViewportSize({ width: 800, height: 560 });
    await page.waitForTimeout(900);
    await page.keyboard.type('size');
    await page.keyboard.press('Enter');
    say(
      'and follows the window',
      await until(async () => new Set((await text())!.match(/\d+ columns/g)).size === 2),
      await text(),
    );
    await page.keyboard.type('exit');
    await page.keyboard.press('Enter');
    say(
      'the end is said',
      await until(async () => (await page.locator('.shell-note').textContent())!.includes('Session ended')),
    );
    await stop();
    await serve('--home', 'docker', '--sockets', 'blocked');
    const blocked = await open(browser, '#home/terminal/machine%2Fmini');
    say(
      'a proxy without websockets is explained',
      await until(async () => (await blocked.locator('.shell-note').textContent())!.includes('allow WebSocket')),
    );
  },
  async many(browser) {
    await serve('--home', 'docker', '--many', '300');
    const page = await open(browser, '#home/apps');
    const tiles = page.locator('.app-grid li');
    await tiles.first().waitFor();
    say('all apps are listed', (await tiles.count()) > 300, await tiles.count());
    const type = (text: string) =>
      page.evaluate(async (next) => {
        const input = document.querySelector<HTMLInputElement>('.find input')!;
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        const began = performance.now();
        set.call(input, next);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        return Math.round(performance.now() - began);
      }, text);
    const times = [await type('im'), await type('n'), await type(''), await type('jelly')];
    const took = Math.min(...times);
    say('typing stays quick', took < 250, took);
    say(
      'search finds them',
      await until(async () => (await tiles.count()) < 40 && (await tiles.count()) > 5),
      await tiles.count(),
    );
    await page.getByRole('button', { name: 'Clear search' }).click();
    await page.getByRole('button', { name: 'Filter' }).click();
    await page.getByRole('menuitemradio', { name: 'Stopped' }).click();
    await page.keyboard.press('Escape');
    say('filter by state', await until(async () => (await tiles.count()) < 30), await tiles.count());
    await page.getByRole('button', { name: 'Select', exact: true }).click();
    await page.getByRole('button', { name: 'Select all' }).click();
    const count = await tiles.count();
    await page.locator('.pend .act', { hasText: /^Start/ }).click();
    say(
      'asks before many',
      await until(async () => (await page.locator('.pend-note').textContent())!.includes(`Start ${count} apps?`)),
    );
    await page.locator('.pend .act.main').click();
    say(
      'all of them end',
      await until(
        async () => (await page.locator('.pend-note').textContent())!.includes(`${count} of ${count} done`),
        15_000,
      ),
      await page.locator('.pend-note').textContent(),
    );
  },
  async install(browser) {
    await serve('--home', 'docker');
    const page = await open(browser, '#home/store');
    await page.getByRole('button', { name: 'Install BookStack' }).click();
    await page.getByLabel('Port').fill('99999');
    say(
      'a wrong port is explained',
      await until(async () => (await page.locator('.store-fields').textContent())!.includes('1 to 65535')),
    );
    say('and blocks the button', await page.getByRole('button', { name: 'Install', exact: true }).isDisabled());
    await page.getByLabel('Port').fill('8085');
    say(
      'the files are shown',
      await until(async () => (await page.locator('.files').textContent())!.includes('compose.yaml')),
    );
    await page.getByRole('button', { name: 'Install', exact: true }).click();
    say('progress is shown', await until(async () => (await page.locator('.view-foot').textContent())!.includes('…')));
    await page.getByRole('button', { name: 'Open app' }).click({ timeout: 15_000 });
    say('the new app opens', await until(async () => (await page.locator('.sheet h2').textContent()) === 'BookStack'));
  },
  async windows(browser) {
    await serve('--home', 'cluster');
    const page = await open(browser);
    await ready(page);
    await page.locator('[data-from$="/immich"]').first().click();
    await page.locator('.sheet h2', { hasText: 'Immich' }).waitFor();
    say('address of an open window', (await hash(page)) === '#home/app/immich', await hash(page));
    await page.locator('.facts button.link').first().click();
    say(
      'a window in a window adds to the address',
      await until(async () => /^#home\/(machine|platform)\//.test(await hash(page))),
      await hash(page),
    );
    await page.goBack();
    say(
      'back shows the window before',
      await until(async () => (await page.locator('.sheet h2').textContent()) === 'Immich'),
    );
    await page.goBack();
    await settled(page);
    say('back closes the window', (await hash(page)) === '#home', await hash(page));
    await page.goForward();
    say(
      'forward opens it again',
      await until(async () => (await page.locator('.sheet h2').textContent()) === 'Immich'),
    );
    await page.keyboard.press('Escape');
    await settled(page);
    say(
      'nothing stays hidden after closing',
      (await page.evaluate(
        () =>
          [...document.querySelectorAll<HTMLElement>('[data-widget], [data-from]')].filter(
            (node) => node.style.visibility === 'hidden',
          ).length,
      )) === 0,
    );
    await page.keyboard.press('Control+k');
    await page.keyboard.type('castor');
    await page.keyboard.press('Enter');
    say(
      'search opens a machine',
      await until(async () => (await page.locator('.sheet h2').textContent()) === 'Castor'),
    );
    await page.keyboard.press('Escape');
    await settled(page);
    const act = page.locator('.task', { hasText: 'qBittorrent is down' }).locator('.act');
    await act.click();
    say('an action that interrupts asks first', (await act.textContent())!.includes('Confirm'));
    await act.click();
    say(
      'an action shows progress',
      await until(async () => (await page.locator('.task .act[data-state=busy]').count()) > 0),
    );
    say(
      'a solved issue leaves and the headline follows',
      await until(
        async () => /All (apps running|systems operational)/.test((await page.locator('.headline h1').textContent())!),
        9000,
      ),
      await page.locator('.headline h1').textContent(),
    );
    await page.context().close();
    const deep = await open(browser, '#app/forgejo');
    say(
      'a link from a notification opens the window',
      await until(async () => (await deep.locator('.sheet h2').textContent()) === 'Forgejo'),
    );
    await deep.keyboard.press('Escape');
    await settled(deep);
    await deep.evaluate(() => void (location.hash = '#app/forgejo/changes'));
    await deep.locator('.trail').waitFor();
    await deep.evaluate(() => void (location.hash = '#app/forgejo/settings'));
    say(
      'a link to another tab of an open window',
      await until(async () => (await deep.locator('.set-board').count()) === 1),
    );
    await deep.keyboard.press('Escape');
    await settled(deep);
    say('closing it stays on the site', (await hash(deep)) === '#home', await hash(deep));
  },
  async pages(browser) {
    await serve('--home', 'docker');
    const page = await open(browser);
    const other = await open(browser);
    await Promise.all([ready(page), ready(other)]);
    const before = await order(page);
    await page.getByRole('button', { name: 'Edit page' }).click();
    const first = (await page.locator(`[data-widget="${before[0]}"]`).boundingBox())!;
    const third = (await page.locator(`[data-widget="${before[2]}"]`).boundingBox())!;
    await page.mouse.move(first.x + 60, first.y + 80);
    await page.mouse.down();
    await page.mouse.move(third.x + third.width - 20, third.y + 80, { steps: 12 });
    await page.mouse.up();
    say(
      'dragging moves a widget',
      await until(async () => (await order(page)).indexOf(before[0]!) > 0),
      await order(page),
    );
    const moved = await order(page);
    say('another browser shows it at once', await until(async () => (await order(other)).join() === moved.join()), {
      moved,
      other: await order(other),
    });
    const knob = (await page.locator(`[data-widget="${before[0]}"] .knob`).boundingBox())!;
    const wide = (await page.locator(`[data-widget="${before[0]}"]`).boundingBox())!.width;
    await page.mouse.move(knob.x + 12, knob.y + 12);
    await page.mouse.down();
    await page.mouse.move(knob.x - 150, knob.y + 12, { steps: 8 });
    await page.mouse.up();
    say(
      'a corner changes the size',
      await until(async () => (await page.locator(`[data-widget="${before[0]}"]`).boundingBox())!.width < wide - 50),
    );
    await page.getByRole('button', { name: 'Undo' }).click();
    await page.getByRole('button', { name: 'Undo' }).click();
    say(
      'undo puts everything back',
      await until(async () => (await order(page)).join() === before.join()),
      await order(page),
    );
    await page.getByRole('button', { name: 'Add widget' }).click();
    await page.getByRole('button', { name: /^Add Machines\./ }).click();
    say('a click adds a widget', await until(async () => (await order(page)).length === before.length + 1));
    await page.locator('.dock [data-value=page]').click();
    await page.getByRole('button', { name: 'New page' }).click();
    await page.getByLabel('Page name').fill('Living room');
    await page.keyboard.press('Enter');
    say(
      'a new page appears in the other browser',
      await until(async () => (await other.locator('.dock').textContent())!.includes('Living room')),
    );
    const tabs = (from: Page) => from.locator('.dock .tabs-row button').allTextContents();
    await page.locator('.template', { hasText: 'Media' }).click();
    say('a template fills it', await until(async () => (await order(page)).length >= 4), await order(page));
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.getByRole('button', { name: 'Copy page' }).click();
    const text = await page.evaluate(() => navigator.clipboard.readText());
    say('a page can be copied as text', /^pages:\n {2}page-/.test(text) && text.includes('widgets:'), text);
    const was = (await tabs(other)).length - 1;
    await page.getByRole('button', { name: 'Move page left' }).click();
    say(
      'a page can change places',
      await until(async () => (await tabs(other)).findLastIndex((name) => name.includes('Media')) === was - 1),
      await tabs(other),
    );
    await page.getByRole('button', { name: 'Done' }).click();
    await page.locator('.dock [data-value=media]').click();
    say('the page is in the address', await until(async () => (await hash(page)) === '#media'), await hash(page));
    await page.locator('[data-widget]').first().click({ button: 'right' });
    await page.getByText('Remove', { exact: true }).click();
    say(
      'the menu removes a widget',
      await until(
        async () => (await other.evaluate(() => document.querySelectorAll('.grid [data-widget]').length)) > 0,
      ),
    );
  },
  async line(browser) {
    const stop = await serve('--home', 'docker');
    const page = await open(browser);
    await ready(page);
    const live = await until(async () => {
      const now = () => page.locator('[data-widget*=machine] .big').first().textContent();
      const was = await now();
      await page.waitForTimeout(2200);
      return (await now()) !== was;
    }, 12_000);
    say('values move', live);
    await stop();
    say(
      'a lost connection is said calmly',
      await until(async () => (await page.locator('.headline h1').textContent())!.includes('Connection lost'), 9000),
      await page.locator('.headline h1').textContent(),
    );
    say(
      'the last values stay',
      /\d/.test((await page.locator('[data-widget*=memory] .big').first().textContent()) ?? ''),
    );
    await serve('--home', 'docker');
    say(
      'it connects again by itself',
      await until(
        async () => (await page.locator('.headline h1').textContent())!.includes('All systems operational'),
        25_000,
      ),
      await page.locator('.headline h1').textContent(),
    );
  },
  async sign(browser) {
    const stop = await serve('--state', 'login');
    const page = await open(browser, '#machines');
    await page.getByLabel('Name').fill('Alex');
    await page.getByLabel('Password').fill('wrong password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    say(
      'a wrong password is refused',
      await until(async () => (await page.locator('.headline p').textContent())!.includes('not correct')),
    );
    await page.getByLabel('Password').fill('labstead-demo');
    await page.keyboard.press('Enter');
    await ready(page);
    say('sign in opens the asked page', (await hash(page)) === '#machines', await hash(page));
    await page.getByRole('button', { name: 'Account and settings' }).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    say(
      'sign out shows the sign-in page',
      await until(async () => (await page.locator('.headline h1').textContent())!.includes('Sign in')),
    );
    await stop();
    const halt = await serve('--state', 'claim');
    const fresh = await open(browser);
    await fresh.getByRole('switch').click();
    say('the dark page has one switch', await until(async () => (await fresh.locator('.dark').count()) === 0));
    await halt();
    const close = await serve('--state', 'address');
    const strange = await open(browser);
    await strange.getByRole('button', { name: 'Allow address' }).click();
    await ready(strange);
    say('a new address can be allowed', true);
    await close();
    await serve('--empty');
    const empty = await open(browser);
    await ready(empty);
    say('an empty page offers to add a widget', (await empty.locator('.grid .empty').count()) === 1);
    await empty.locator('.grid .empty').click();
    await empty.getByRole('button', { name: /^Add Needs attention\./ }).click();
    say(
      'the first widget makes the first page',
      await until(
        async () => (await order(empty)).length === 1 && (await empty.locator('.dock').textContent()) !== null,
      ),
    );
  },
  wide: (browser) =>
    fits(browser, 'cluster', [
      [1920, 1015],
      [1440, 900],
    ]),
  narrow: (browser) =>
    fits(browser, 'docker', [
      [834, 1112],
      [390, 844],
    ]),
  async size(browser) {
    await serve('--home', 'docker');
    const loaded: { url: string; bytes: number }[] = [];
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.on('response', async (response) => {
      if (!response.url().includes('/_next/')) return;
      const body = await response.body().catch(() => null);
      if (body)
        loaded.push({
          url: response.url(),
          bytes: /\.woff2/.test(response.url()) ? body.length : gzipSync(body).length,
        });
    });
    await page.addInitScript(() => void Object.assign(window, { requestIdleCallback: () => 0 }));
    const began = Date.now();
    await page.goto(address);
    await ready(page);
    const took = Date.now() - began;
    await page.waitForTimeout(500);
    const sum = (end: string) =>
      Math.round(loaded.filter(({ url }) => url.includes(end)).reduce((all, one) => all + one.bytes, 0) / 1000);
    const js = sum('.js');
    console.log(
      `first load: ${js} kB scripts, ${sum('.css')} kB styles, ${sum('.woff2')} kB fonts (gzip), ${loaded.length} files, page after ${took} ms`,
    );
    for (const { url, bytes } of loaded.sort((a, b) => b.bytes - a.bytes).slice(0, 8))
      console.log(`  ${Math.round(bytes / 1000)} kB ${url.split('/').pop()}`);
    say('first load stays small', js < MOST_SCRIPT, js);
  },
};

const browser = await chromium.launch({
  ...(process.env.CHROMIUM && { executablePath: process.env.CHROMIUM }),
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  await parts[part]!(browser);
} catch (error) {
  const pages = browser.contexts().flatMap((context) => context.pages());
  if (process.env.SHOTS)
    for (const [i, page] of pages.entries())
      await page.screenshot({ path: `${process.env.SHOTS}/${part}-${i}.png`, timeout: 15_000 }).catch(() => {});
  say(`${part} stopped: ${(error as Error).message.split('\n').slice(0, 3).join(' ')}`, false);
}
await browser.close();
for (const server of servers) server.kill();
console.log(failed ? `${part}: ${failed} failed` : `${part}: all good`);
process.exitCode = failed ? 1 : 0;
