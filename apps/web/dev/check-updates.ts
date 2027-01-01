import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { type Browser, chromium, type Page } from '@playwright/test';

const names = ['updates', 'rules', 'git', 'many', 'quiet', 'guest', 'log'];
const part = process.argv[2] ?? 'updates';
const port = Number(process.env.PORT) || 7591 + Math.max(0, names.indexOf(part));
const servers = new Set<ChildProcess>();
async function serve(...options: string[]) {
  const file = fileURLToPath(new URL('./server.ts', import.meta.url));
  const server = spawn(process.execPath, [file, '--port', String(port), ...options], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  servers.add(server);
  await once(server.stdout!, 'data');
  return async () => {
    servers.delete(server);
    server.kill();
    await once(server, 'exit');
  };
}
let failed = 0;
const say = (name: string, ok: boolean, more: unknown = '') => {
  if (!ok) failed++;
  console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(more));
};
const until = async (test: () => Promise<boolean>, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((done) => setTimeout(done, 60)))
    if (await test().catch(() => false)) return true;
  return false;
};
async function open(browser: Browser, hash: string) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on('pageerror', (error) => say(`page error: ${error.message}`, false));
  await page.goto(`http://127.0.0.1:${port}/${hash}`);
  await page.locator('.sheet').waitFor();
  return page;
}

const title = (page: Page) => page.locator('.up-verdict');
const groupOf = (page: Page, name: string) =>
  page.locator('.up-line', { has: page.locator('b', { hasText: new RegExp(`^${name}$`) }) }).first();
const wide = (page: Page) =>
  page.evaluate(() => {
    const box = document.querySelector('.sheet')!.getBoundingClientRect();
    const cut = [...document.querySelectorAll<HTMLElement>('.up-foot button, .up-facts b, .up-verdict, .up-path b')]
      .filter((node) => node.scrollWidth > node.clientWidth + 1 && !node.classList.contains('cut'))
      .map((node) => node.textContent);
    const out = [...document.querySelectorAll<HTMLElement>('.sheet button, .sheet h3')]
      .filter((node) => {
        const own = node.getBoundingClientRect();
        return own.width > 0 && own.right > box.right + 1;
      })
      .map((node) => node.textContent);
    return { cut, out };
  });

const parts: Record<string, (browser: Browser) => Promise<void>> = {
  async updates(browser) {
    const stop = await serve('--home', 'docker', '--pace', '0.5');
    const page = await open(browser, '#home/updates/vaultwarden');
    await title(page).waitFor();
    say('the asked update is open', (await page.locator('.up-head h3').textContent()) === 'Vaultwarden');
    await page.getByRole('button', { name: 'Install now', exact: true }).last().click();
    say(
      'the row moves to Installing',
      await until(async () => (await groupOf(page, 'Vaultwarden').getAttribute('data-in')) === 'Installing'),
    );
    say('the steps run', await until(async () => (await page.locator('.up-path [data-state=now]').count()) === 1));
    say(
      'it turns green and stays',
      await until(async () => (await groupOf(page, 'Vaultwarden').getAttribute('data-in')) === 'Installed', 12_000),
    );
    say(
      'memory is shown before and after',
      await until(async () => (await page.locator('.up-before').textContent())!.includes('from')),
    );
    await page.getByRole('button', { name: 'Roll back to 1.36.0' }).click();
    say(
      'a rollback asks and warns',
      await until(async () => (await page.locator('.up-foot').textContent())!.includes('not the data')),
    );
    await page.getByRole('button', { name: 'Confirm rollback' }).click();
    say(
      'it is rolled back',
      await until(async () => (await groupOf(page, 'Vaultwarden').getAttribute('data-in')) === 'Rolled back', 12_000),
    );

    await groupOf(page, 'Paperless').click();
    say('missing notes are said', await until(async () => (await page.locator('.up-missing').count()) === 1));
    await page.getByRole('button', { name: 'Install now', exact: true }).last().click();
    say(
      'a failure says why',
      await until(
        async () => ((await page.locator('.up-why').textContent()) ?? '').includes('connection was refused'),
        12_000,
      ),
    );
    say('with the failed step', (await page.locator('.up-path [data-state=bad]').count()) === 1);
    say('and one main way out', (await page.locator('.up-foot .act.main').count()) === 1);
    await page.getByRole('button', { name: 'History', exact: true }).click();
    await page.getByRole('button', { name: 'View incident' }).click();
    say(
      'the incident shows the fix',
      await until(async () => (await page.locator('.view-foot').textContent())!.includes('Roll back to 2.20.4')),
    );
    await page.getByRole('button', { name: 'Roll back to 2.20.4' }).click();
    say(
      'the fix runs to the end',
      await until(async () => (await page.locator('.flow[data-done]').count()) === 1, 14_000),
    );
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Pending', exact: true }).click();
    await groupOf(page, 'Immich').click();
    await page.getByRole('button', { name: 'Fix with AI' }).click();
    say(
      'the fix says what was not tested',
      await until(async () => ((await page.locator('.up-note').textContent()) ?? '').includes('Not tested'), 9000),
    );
    say(
      'and that nothing is installed yet',
      (await page.locator('.up-note').textContent())!.includes('Nothing is installed before'),
    );
    await page.getByRole('button', { name: 'Install with fix' }).click();
    say('installing a fix asks first', (await page.getByRole('button', { name: 'Confirm install' }).count()) === 1);

    await groupOf(page, 'MariaDB for Nextcloud').click();
    await page.getByRole('button', { name: 'View Nextcloud update' }).click();
    say(
      'a blocked update leads to the one before',
      await until(async () => (await page.locator('.up-head h3').textContent()) === 'Nextcloud'),
    );
    await page.getByRole('button', { name: 'Schedule for 03:00' }).click();
    say('it is scheduled', await until(async () => (await title(page).textContent())!.includes('Scheduled for 03:00')));
    await page.getByRole('button', { name: 'Scheduled', exact: true }).click();
    say(
      'and can be taken back',
      await until(async () => (await groupOf(page, 'Nextcloud').getAttribute('data-in')) === 'Review required'),
    );
    await page.getByRole('button', { name: 'More times' }).click();
    await page.getByRole('menuitem', { name: 'Choose a time…' }).click();
    await page.getByRole('button', { name: 'Schedule', exact: true }).click();
    say(
      'an own time can be chosen',
      await until(async () => (await groupOf(page, 'Nextcloud').getAttribute('data-in')) === 'Scheduled'),
    );
    await page.getByRole('button', { name: 'Skip version' }).click();
    say(
      'a version can be skipped',
      await until(async () => (await groupOf(page, 'Nextcloud').getAttribute('data-in')) === 'Skipped'),
    );
    await page.getByRole('button', { name: /^Install \d now$/ }).click();
    say(
      'several install at once',
      await until(async () => (await page.locator('.up-line[data-in=Installing]').count()) >= 2),
    );
    await stop();
  },
  async rules(browser) {
    const stop = await serve('--home', 'docker');
    const page = await open(browser, '#home/updates');
    await page.getByRole('button', { name: 'Versions', exact: true }).click();
    await page.getByLabel('Search versions').fill('qbit');
    await groupOf(page, 'qBittorrent').click();
    say(
      'a locked setting says why',
      await until(
        async () =>
          (await page.locator('.up-own [data-locked]').count()) === 2 &&
          (await page.locator('.up-own').textContent())!.includes('No version numbers'),
      ),
    );
    await page.getByLabel('Search versions').fill('vaultw');
    await groupOf(page, 'Vaultwarden').click();
    await page.locator('.up-own [data-value=off]').click();
    await page.getByLabel('Search versions').fill('');
    say(
      'an own rule makes an exception',
      await until(async () => (await page.locator('.up-list section').first().textContent())!.includes('Vaultwarden')),
    );
    await page.getByRole('button', { name: 'Pending', exact: true }).click();
    say(
      'an app that is off leaves the list',
      await until(async () => (await groupOf(page, 'Vaultwarden').count()) === 0),
    );
    await page.getByRole('button', { name: 'Rules', exact: true }).click();
    const sum = () => page.locator('.up-sum').textContent();
    await page.locator('.up-sum dd', { hasText: /\d/ }).first().waitFor();
    const before = await sum();
    await page.locator('[aria-label="Minimum release age"] [data-value="7"]').click();
    say('the preview follows a rule', await until(async () => (await sum()) !== before));
    const other = await open(browser, '#home/updates//rules');
    await other.getByRole('button', { name: 'Rules', exact: true }).click();
    say(
      'the rule is stored',
      await until(
        async () =>
          (await other.locator('[aria-label="Minimum release age"] [aria-pressed=true]').textContent()) === '7 days',
      ),
    );
    await stop();
    const halt = await serve('--home', 'docker', '--updates', 'other');
    const paused = await open(browser, '#home/updates');
    say(
      'another updater pauses the window',
      await until(async () => (await paused.locator('.take h3').textContent()) === 'Watchtower is active'),
    );
    say(
      'with what switching does',
      (await paused.locator('.take > p').first().textContent())!.includes('imports 2 rules, stops Watchtower'),
    );
    await paused.getByRole('button', { name: 'Switch to built-in updates' }).click();
    say('switching ends in the list', await until(async () => (await paused.locator('.up-line').count()) > 4, 12_000));
    await halt();
    const end = await serve('--home', 'docker', '--updates', 'first');
    const first = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await first.goto(`http://127.0.0.1:${port}/`);
    const widget = first.locator('[data-widget]', { hasText: 'Updates' }).filter({ hasText: /Checking…|Still active/ });
    say(
      'nothing is offered while other services are checked',
      await until(() => widget.getByText('Checking…').isVisible()),
    );
    say('without a button to install', (await widget.getByRole('button', { name: /Install|Review/ }).count()) === 0);
    say('then it pauses for the service it found', await until(() => widget.getByText('Still active').isVisible()));
    await end();
    await serve('--home', 'docker', '--updates', 'none');
    const none = await open(browser, '#home/updates');
    say(
      'no updates is a calm page',
      await until(async () => (await none.locator('.up-empty').textContent())!.includes('up to date')),
    );
  },
  async git(browser) {
    await serve('--home', 'cluster');
    const page = await open(browser, '#git/changes');
    await page.locator('.change').first().waitFor();
    const all = await page.locator('.change').count();
    say('changes are listed by day', all > 20 && (await page.locator('.view-body h3').count()) > 5, all);
    say(
      'the one that broke an app is marked',
      (await page.locator('.change', { hasText: 'Caused an outage' }).count()) === 1,
    );
    await page.getByRole('button', { name: 'Filter' }).click();
    await page.getByRole('menuitemradio', { name: /^Kim/ }).click();
    await page.keyboard.press('Escape');
    say('a filter by person', await until(async () => (await page.locator('.change').count()) < all / 2));
    await page.getByRole('button', { name: /^Filter: Kim/ }).click();
    await page.getByRole('menuitemradio', { name: 'All authors' }).click();
    await page.keyboard.press('Escape');
    const undo = page.locator('.change .act').first();
    await undo.click();
    say('a rollback asks first', (await undo.textContent())!.includes('Confirm'));
    await undo.click();
    say('and shows progress', await until(async () => (await page.locator('.change .act[data-state]').count()) === 1));
    await page.getByRole('button', { name: 'Open Mount the movies folder at boot' }).click();
    say(
      'a pull request opens',
      await until(async () => (await page.locator('.sheet h2').textContent()) === 'Mount the movies folder at boot'),
    );
    await page.locator('.view-foot .act', { hasText: 'Merge' }).click();
    await page.locator('.view-foot .act', { hasText: 'Confirm' }).click();
    say(
      'it can be merged',
      await until(async () => (await page.locator('.view-title p').textContent()) === 'Merged', 9000),
    );

    await page.evaluate(() => void (location.hash = '#git/sync'));
    await page.locator('.differs li b').first().waitFor();
    say('what differs is listed', (await page.locator('.differs li').count()) >= 2);
    await page.locator('.sheet .act.main', { hasText: 'Sync' }).click();
    say('syncing solves it', await until(async () => (await page.locator('.differs').count()) < 2, 9000));
    await page.evaluate(() => void (location.hash = '#git/builds'));
    await page.locator('.sheet .act', { hasText: 'Retry' }).click();
    say(
      'a failed build runs again',
      await until(async () => (await page.locator('.sheet .task', { hasText: 'Running…' }).count()) >= 2, 9000),
    );
  },
  async many(browser) {
    await serve('--home', 'docker', '--updates', 'many');
    const page = await open(browser, '#home/updates');
    await page.locator('.up-line').nth(70).waitFor();
    say(
      '80 updates are listed',
      (await page.locator('.up-line').count()) === 80,
      await page.locator('.up-line').count(),
    );
    const took = await page.evaluate(async () => {
      const rows = document.querySelectorAll<HTMLElement>('.up-line');
      const began = performance.now();
      rows[20]!.click();
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return Math.round(performance.now() - began);
    });
    say('another one opens quickly', took < 400, took);
    for (const [width, height] of [
      [1920, 1015],
      [1440, 900],
      [834, 1112],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width, height });
      const back = page.getByRole('button', { name: 'Back', exact: true });
      if (width < 760) await back.click();
      await groupOf(page, 'A very long name of an app that somebody gave to a container by hand').click();
      await page.waitForTimeout(500);
      const { cut, out } = await wide(page);
      say(`${width}: long names fit`, !cut.length && !out.length, { cut, out });
    }
  },
  async quiet(browser) {
    const stop = await serve('--home', 'docker');
    const page = await open(browser, '#home/updates/immich');
    await page.evaluate(() =>
      fetch('/api/call/settings.save', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ assistant: { on: false } }),
      }),
    );
    const copy = page.getByRole('button', { name: 'Copy instructions' });
    say('without the assistant there are instructions', await until(async () => (await copy.count()) === 1));
    const words: string[] = [];
    for (const name of ['Immich', 'Vaultwarden', 'Debian packages', 'MariaDB for Nextcloud']) {
      await groupOf(page, name).click();
      words.push((await page.locator('.sheet').innerText()) ?? '');
    }
    for (const tab of ['History', 'Versions', 'Rules']) {
      await page.getByRole('button', { name: tab, exact: true }).click();
      await page.waitForTimeout(300);
      words.push((await page.locator('.sheet').innerText()) ?? '');
    }
    const found = words
      .join(' ')
      .replaceAll('Home Assistant', '')
      .match(/\bAI\b|\bassistant\b|\bprompt\b/gi);
    say('and no word about AI', !found, found);
    await page.getByRole('button', { name: 'Pending', exact: true }).click();
    await stop();
    await page.waitForTimeout(4000);
    say('a lost connection keeps the list', (await page.locator('.up-line').count()) > 5);
  },
  async log(browser) {
    const stop = await serve('--home', 'docker', '--pace', '1.5', '--lines', '5000');
    const page = await open(browser, '#home/updates/debian');
    const row = page.locator('.up-pane .file-head[aria-expanded]', { hasText: 'Log' });
    const install = (id: string) =>
      page.evaluate(
        (one) =>
          fetch('/api/call/updates.install', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ids: [one], when: 'now', anyway: true }),
          }).then(({ ok }) => ok),
        id,
      );
    const box = page.getByRole('region', { name: 'Log lines' });
    const top = () => row.evaluate((node) => node.getBoundingClientRect().y);
    const below = () => box.evaluate((node) => Math.round(node.scrollHeight - node.clientHeight - node.scrollTop));
    await title(page).waitFor();
    say('there is no row without a log', (await row.count()) === 0);
    await install('debian');
    await row.waitFor();
    say(
      'the closed row shows the newest line',
      await until(async () => (await row.locator('.cut').innerText()).length > 5),
    );
    await row.scrollIntoViewIfNeeded();
    const before = await top();
    await row.press('Enter');
    await box.waitFor();
    say('opening moves nothing above it', Math.abs((await top()) - before) < 1, [before, await top()]);
    say('it follows the end', await until(async () => (await box.locator('p').count()) > 50 && (await below()) < 24));
    await box.evaluate((node) => node.scrollTo(0, 0));
    say('a way back to the end appears', await until(() => page.getByRole('button', { name: 'Follow' }).isVisible()));
    await groupOf(page, 'Debian packages').locator('.up-when, .tab').first().waitFor();
    say('it stays where somebody reads', (await box.evaluate((node) => node.scrollTop)) === 0);
    await until(async () => (await title(page).innerText()).includes('Installed'), 20_000);
    say('it stays open when the update is done', await box.isVisible());
    say('all lines are there', await until(async () => (await box.locator('p').count()) > 4900));
    await page.getByRole('button', { name: 'Go to end' }).click();
    say('one click goes to the end', await until(async () => (await below()) < 24));
    await page.goto(`http://127.0.0.1:${port}/#home/updates/paperless`);
    await install('paperless');
    const reason = box.locator('[data-why]');
    await reason.waitFor({ timeout: 20_000 });
    say(
      'a failure opens at its reason',
      await until(() =>
        reason.evaluate((node) => {
          const own = node.getBoundingClientRect();
          const inside = (other: Element) =>
            own.top >= other.getBoundingClientRect().top && own.bottom <= other.getBoundingClientRect().bottom;
          return inside(node.closest('.trail-lines')!);
        }),
      ),
    );
    await page.locator('.tabs-row button', { hasText: 'History' }).click();
    await page.locator('.up-line').nth(1).click();
    say(
      'the past has its log too, closed',
      await until(async () => (await row.getAttribute('aria-expanded')) === 'false'),
    );
    await stop();
  },
  async guest(browser) {
    await serve('--home', 'cluster', '--state', 'login');
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    page.on('pageerror', (error) => say(`page error: ${error.message}`, false));
    await page.goto(`http://127.0.0.1:${port}/#git/updates`);
    await page.getByLabel('Name').fill('Kim');
    await page.getByLabel('Password').fill('labstead-demo');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.locator('.up-foot').waitFor();
    const foot = () => page.locator('.up-foot').innerText();
    say(
      'a guest is told why nothing can be installed',
      await until(async () => (await foot()).includes('No permission')),
    );
    say('and sees no buttons for it', (await page.locator('.up-foot button, .up-all').count()) === 0);
    await page.getByRole('button', { name: 'Rules', exact: true }).click();
    await page.locator('.up-rules [role=switch]').first().waitFor();
    say('rules are locked', (await page.locator('.up-rules [role=switch]:not([disabled])').count()) === 0);
    await page.evaluate(() => void (location.hash = '#git/changes'));
    await page.locator('.change').first().waitFor();
    say('a guest cannot roll back', (await page.locator('.change .act').count()) === 0);
    await page.evaluate(() => void (location.hash = '#git/pullRequest/alex%2Fhomelab%2341'));
    await page.locator('.sheet h2', { hasText: 'Mount the movies' }).waitFor();
    say('or merge', (await page.locator('.view-foot .act').count()) === 0);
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
