import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { type Browser, type BrowserContextOptions, chromium, type Page } from '@playwright/test';
import { PASSWORD, tickets } from './access.ts';

const names = ['settings', 'alerts', 'people', 'agents', 'own', 'enter', 'rights', 'below', 'wide', 'narrow'];
const part = process.argv[2] ?? 'settings';
const port = Number(process.env.PORT ?? 7680 + Math.max(0, names.indexOf(part)));
const base = part === 'below' ? '/lab' : '';
const origin = `http://localhost:${port}`;
const serve = async (...options: string[]) => {
  const file = fileURLToPath(new URL('./server.ts', import.meta.url));
  const child = spawn(process.execPath, [file, '--port', String(port), '--still', '--base', base, ...options], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  process.once('exit', () => child.kill());
  await Promise.race([
    once(child.stdout!, 'data'),
    once(child, 'exit').then(() => Promise.reject(new Error(`The test server could not start on port ${port}`))),
  ]);
};
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => process.exit(1));

let failed = 0;
const say = (name: string, ok: boolean, more: unknown = '') => {
  if (!ok) failed++;
  console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(more));
};
const until = async (test: () => Promise<boolean>, ms = 6000) => {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    if (await test().catch(() => false)) return true;
    await new Promise((done) => setTimeout(done, 50));
  }
  return false;
};
const open = async (browser: Browser, path = '', options: BrowserContextOptions = {}) => {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
    permissions: ['clipboard-read', 'clipboard-write'],
    ...options,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.on('pageerror', (error) => say(`page error: ${error.message}`, false));
  page.on(
    'console',
    (message) =>
      message.type() === 'error' &&
      !/Failed to load resource|ERR_|WebSocket/.test(message.text()) &&
      say(`console: ${message.text().slice(0, 300)}`, false),
  );
  await page.goto(`${origin}${base}/${path}`);
  await page.locator('.sheet, .headline').first().waitFor();
  return page;
};
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' });
const text = (page: Page, where: string) => page.locator(where).first().textContent();
const sees = (page: Page, where: string, words: string) =>
  until(async () => ((await text(page, where)) ?? '').includes(words));
const call = (page: Page, name: string, input: unknown = {}) =>
  page.evaluate(
    async ([path, body]) =>
      (
        await fetch(path!, { method: 'POST', headers: { 'content-type': 'application/json' }, body: body as string })
      ).json(),
    [`${base}/api/call/${name}`, JSON.stringify(input)],
  );
const settings = (page: Page) => call(page, 'settings.save', {});
const line = (page: Page, name: string) => page.locator('.up-line', { hasText: name });
const passkeys = async (page: Page) => {
  const session = await page.context().newCDPSession(page);
  await session.send('WebAuthn.enable');
  await session.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
};
const signIn = async (page: Page, name: string) => {
  if (await button(page, 'Use a password').count()) await button(page, 'Use a password').click();
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.keyboard.press('Enter');
  await page.locator('.grid').waitFor();
};

async function fits(browser: Browser, screens: [number, number, number][]) {
  await serve();
  const views = ['settings', 'settings/-/look', 'settings/-/names', 'settings/-/watch', 'settings/-/login'];
  const more = ['settings/-/file', 'access', 'access/alex', 'access/sam', 'access/invite', 'access/connect'];
  await Promise.all(
    screens.map(async ([width, height, deviceScaleFactor]) => {
      const page = await open(browser, '', { viewport: { width, height }, deviceScaleFactor });
      await page.locator('.grid').waitFor();
      for (const view of [...views, ...more, 'account', 'log', 'needs', 'alerts']) {
        await page.evaluate((to) => void (location.hash = `#home/${to}`), view);
        await page.locator('.sheet').waitFor();
        await page.waitForTimeout(350);
        const box = (await page.locator('.sheet').boundingBox())!;
        const wide = await page.locator('.view-body').evaluate((node) => node.scrollWidth - node.clientWidth);
        const cut = await page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>('.sheet :is(.act, .big, .acc-piece, .rule b, .under)')]
            .filter((node) => node.scrollWidth > node.clientWidth + 1 && node.clientWidth > 0)
            .map((node) => node.textContent),
        );
        const inside = box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= height + 1;
        say(`${width}: ${view} fits`, inside && wide <= 0 && !cut.length, { box, wide, cut });
        await page.keyboard.press('Escape');
        await page.locator('.sheet').waitFor({ state: 'detached' });
      }
      await page.context().close();
    }),
  );
}

const parts: Record<string, (browser: Browser) => Promise<void>> = {
  async settings(browser) {
    await serve();
    const page = await open(browser, '#home/settings');
    const other = await open(browser);
    await button(page, '°F').click();
    say('a choice is saved', await until(async () => (await settings(page)).units.temperature === 'fahrenheit'));
    await page.getByRole('textbox', { name: 'Name' }).fill('Cabin');
    await other.locator('.me').click();
    say('another browser shows the new name', await sees(other, '.menu-name', 'Cabin'));
    await page.getByLabel('Price per kWh').hover();
    await page.mouse.wheel(0, -120);
    say(
      'the mouse wheel changes the price by one cent',
      await until(async () => (await settings(page)).units.energyPrice === 0.27),
      (await settings(page)).units,
    );
    await button(page, 'Change time zone').click();
    await page.getByLabel('Search time zones').fill('new york');
    await page.getByRole('option').first().click();
    say(
      'a time zone is found and saved',
      await until(async () => (await settings(page)).units.timeZone === 'America/New_York'),
    );
    await button(page, 'Appearance').click();
    await button(page, 'Small').click();
    say(
      'the look changes at once, in every browser',
      await until(async () => (await other.evaluate(() => document.documentElement.dataset.corners)) === 'small'),
    );
    await button(page, 'Names').click();
    await button(page, /^Immich/).click();
    await page.getByLabel('Name', { exact: true }).fill('Photos');
    say('an app gets its own name', await sees(page, '.names-list [aria-pressed=true]', 'Photos'));
    await button(page, 'Reset').click();
    say('and its first name back', await sees(page, '.names-list [aria-pressed=true]', 'Immich'));
    await button(page, /^AdGuard Home/).click();
    await page.getByLabel('Name', { exact: true }).fill('Zebra');
    say(
      'the same app stays open when the list is sorted again',
      await sees(page, '.names-list [aria-pressed=true]', 'Zebra'),
    );
    await button(page, 'Reset').click();
    await button(page, /^Immich/).click();
    await button(page, 'Hide').click();
    say('an app can be hidden', await until(async () => (await text(page, '.names-list'))!.includes('Hidden')));
    await page.locator('.names-list section:last-child button').click();
    await button(page, 'Show').click();
    say('and shown again', await until(async () => !(await text(page, '.names-list'))!.includes('Hidden')));
    await button(page, 'File').click();
    const file = page.getByLabel('homelab.yaml');
    const whole = async () => (await file.inputValue()).includes('size: 100');
    say('the file is shown', await until(whole));
    const before = await file.inputValue();
    await file.fill(before.replace('size: 100', 'size: 101'));
    const wrong = before.split('\n').findIndex((one) => one.includes('size: 100')) + 1;
    say('a mistake is shown with its line', await sees(page, '.file-faults', `Line ${wrong}:`));
    say('and can not be applied', await button(page, 'Apply').isDisabled());
    await file.fill(before.replace('size: 100', 'size: 110'));
    say('a change is announced', await sees(page, '.file-fine', '1 change to apply'));
    await button(page, 'Apply').click();
    say('and applied', await until(async () => (await settings(page)).look.size === 110));
  },
  async alerts(browser) {
    await serve();
    const page = await open(browser, '#home/settings/-/watch');
    const row = page.locator('.plug-rights li', { hasText: 'Disk usage above' });
    await row.locator('.tabs').hover();
    await page.mouse.wheel(0, -120);
    say('the mouse wheel changes a limit', await until(async () => (await settings(page)).limits.disk === 95));
    await row.getByRole('button', { name: 'Off' }).click();
    say('a limit can be off', await until(async () => (await settings(page)).limits.disk === null));
    await page.getByRole('switch', { name: 'Failed jobs' }).click();
    say('events can be off', await until(async () => (await settings(page)).alerts.jobs === false));
    await page.getByRole('switch', { name: 'Quiet hours' }).click();
    await page.getByLabel('From').fill('22:30');
    say('quiet hours are saved', await until(async () => (await settings(page)).alerts.quiet?.from === '22:30'));
    await button(page, 'Push').click();
    say('push can be chosen', await until(async () => (await settings(page)).alerts.channels.includes('push')));
    say('this browser has a switch or a reason', (await page.getByText('Push on this device').count()) > 0);
    await button(page, 'Send test message').click();
    say('a failed test tells why', await sees(page, '.watch-test', 'not enabled on any device'));
    await page.keyboard.press('Escape');
    await page.locator('.sheet').waitFor({ state: 'detached' });
    await page.evaluate(() => void (location.hash = '#home/needs'));
    await button(page, 'Mute Immich restarts').click();
    await page.getByRole('menuitem', { name: '1 day' }).click();
    say('an alert can be muted', await until(async () => (await button(page, 'Unmute').count()) === 1));
    await button(page, 'Unmute').click();
    say('and unmuted', await until(async () => (await button(page, 'Mute Immich restarts').count()) === 1));
    await button(page, 'Mute alerts').click();
    await page.getByRole('menuitem', { name: '1 hour' }).click();
    say('all alerts can be muted', await sees(page, '.view-title p', 'Alerts are muted until'));
    await button(page, 'Show all').click();
    say('ended alerts are listed by day', await until(async () => (await page.locator('.sheet .sub').count()) > 1));
  },
  async people(browser) {
    await serve();
    const page = await open(browser, '#home/access');
    await line(page, 'Sam').click();
    await page.locator('[data-piece=jobs]').click();
    await page.getByRole('radio', { name: 'Allowed' }).click();
    const piece = (id: string, mark: string) =>
      until(async () => (await page.locator(`[data-piece=${id}]`).getAttribute('data-mark')) === mark);
    say('a click moves a piece', await piece('jobs', 'allow'));
    const from = (await page.locator('[data-piece=logs]').boundingBox())!;
    const to = (await page.locator('[data-group=allow]').boundingBox())!;
    await page.mouse.move(from.x + 40, from.y + 18);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width - 60, to.y + 30, { steps: 10 });
    await page.mouse.up();
    say('dragging moves a piece', await piece('logs', 'allow'));
    const sam = async () => (await call(page, 'access.list')).find(({ id }: { id: string }) => id === 'sam');
    say(
      'the server has it',
      await until(async () => JSON.stringify((await sam()).marks) === '{"logs":"allow"}'),
      await sam(),
    );
    await button(page, 'Reset 1 exception').click();
    say('exceptions can be reset', await until(async () => Object.keys((await sam()).marks).length === 0));
    await button(page, 'Select apps').click();
    await button(page, 'All apps').last().click();
    await page.locator('.acc-app', { hasText: 'Jellyfin' }).click();
    say('apps can be chosen', await until(async () => (await sam()).apps?.join() === 'jellyfin'), await sam());
    await page.getByLabel('Name', { exact: true }).fill('Samira');
    await page.keyboard.press('Enter');
    say('a name changes in its place', await until(async () => (await sam()).name === 'Samira'));
    await button(page, 'Pause access').click();
    say('access can be paused', await until(async () => (await sam()).paused));
    await button(page, 'Resume access').click();
    say('and resumed', await until(async () => !(await sam()).paused));
    await button(page, 'Create login link').click();
    await button(page, 'Copy login link').click();
    const link = await page.evaluate(() => navigator.clipboard.readText());
    say('a login link can be copied', /#enter\/[\w-]+$/.test(link), link);
    await button(page, 'Remove user').click();
    await button(page, 'Confirm removal').click();
    say('a user can be removed', await until(async () => (await line(page, 'Samira').count()) === 0));
    await button(page, 'Invite user').click();
    say('an invite needs a name', await button(page, 'Create invite link').isDisabled());
    await page.getByLabel('Name', { exact: true }).fill('Robin');
    await page.locator('.acc-app', { hasText: 'Immich' }).click();
    await button(page, 'Create invite link').click();
    await button(page, 'Copy invite link').click();
    const invite = await page.evaluate(() => navigator.clipboard.readText());
    const guest = await open(browser, new URL(invite).hash);
    say('the invite opens with the name', await sees(guest, '.headline h1', 'Invite for Robin'));
    await page.evaluate(() => void (location.hash = '#home/log'));
    await page.getByLabel('Search', { exact: true }).last().fill('robin');
    say('the log tells it', await sees(page, '.log', 'Invited Robin'));
    await page.getByLabel('Search', { exact: true }).last().fill('no such thing');
    say('a search without results says so', await sees(page, '.sheet .none', 'No results'));
  },
  async agents(browser) {
    await serve();
    const page = await open(browser, '#home/access/connect');
    await page.getByRole('radio', { name: 'Codex' }).click();
    await page.getByRole('radio', { name: /^Propose changes/ }).click();
    await button(page, 'Copy command').click();
    const command = await page.evaluate(() => navigator.clipboard.readText());
    say('the command has the address of this site', command.includes(`homelab --url ${origin}/mcp`), command);
    say('it waits for the command', await sees(page, '.acc-wait', 'Waiting for the command'));
    const other = await page.context().newPage();
    await other.goto(`${origin}/agent?client_id=Codex`);
    say('it notices the sign-in', await sees(page, '.acc-wait', 'Waiting for the sign-in'));
    say('the page names the agent', await sees(other, '.headline h1', 'Connect Codex'));
    const chosen = other.getByRole('radio', { name: /^Propose changes/ });
    say('and the chosen level', await until(async () => (await chosen.getAttribute('aria-checked')) === 'true'));
    await other.getByLabel('Name').fill('Codex on laptop');
    await button(other, 'Connect agent').click();
    await other.waitForURL(/health/);
    say('the list shows the agent', await until(async () => (await line(page, 'Codex on laptop').count()) === 1, 9000));
    const plain = await open(browser, '#home/access/connect', { baseURL: origin });
    await plain.goto(`http://127.0.0.1:${port}/#home/access/connect`);
    await button(plain, 'Create token').click();
    say('without https it uses a token', await sees(plain, '.acc-run', 'Authorization: Bearer plt_'));
  },
  async own(browser) {
    await serve('--state', 'login');
    const page = await open(browser);
    await passkeys(page);
    await signIn(page, 'Sam');
    await page.locator('.me').click();
    await page.getByRole('menuitem', { name: 'Account' }).click();
    const count = () => page.locator('.acc-keys').first().locator('li').count();
    await until(async () => (await count()) === 2);
    await button(page, 'Add passkey').click();
    say('a passkey can be added', await until(async () => (await count()) === 3));
    await button(page, 'Change password').click();
    await page.getByLabel('Current password').fill('wrong password');
    await page.getByLabel(/^New password/).fill('another long password');
    await button(page, 'Save password').click();
    say('a wrong password is refused', await sees(page, '.own-acts', 'not correct'));
    await page.getByLabel('Current password').fill(PASSWORD);
    await button(page, 'Save password').click();
    say('the password changes', await until(async () => (await page.getByLabel('Current password').count()) === 0));
    await button(page, 'Add token').click();
    await page.getByLabel(/^Name, such as/).fill('Script');
    await button(page, 'Create token').click();
    say('a token is shown once', await sees(page, '.own-made', 'plr_'));
    await button(page, 'Sign out everywhere').click();
    await button(page, 'Confirm sign-out').click();
    say('signing out everywhere ends it', await sees(page, '.headline h1', 'Sign in'));
    await button(page, 'Use a passkey').first().click();
    await page.locator('.grid').waitFor();
    say('the new passkey signs in', true);
  },
  async enter(browser) {
    await serve('--state', 'login');
    const page = await open(browser, `#enter/${tickets.invite}`);
    await passkeys(page);
    say('an invite names the person', await sees(page, '.headline h1', 'Invite for Noor'));
    await button(page, 'Create passkey').click();
    await page.locator('.grid').waitFor();
    say('a passkey accepts the invite', !page.url().includes('enter'), page.url());
    const back = await open(browser);
    await button(back, 'Use a login code').click();
    await back.getByLabel('Code').fill(tickets.back.toLowerCase().replaceAll('-', ' '));
    await back.keyboard.press('Enter');
    say('a typed code works', await sees(back, '.headline h1', 'Sign in as Sam'));
    await button(back, 'Use a password').click();
    await back.getByLabel(/^Password/).fill('a new long password');
    await back.keyboard.press('Enter');
    await back.locator('.grid').waitFor();
    say('and sets a new password', true);
    const used = await open(browser, `#enter/${tickets.invite}`);
    say('a used link says so', await sees(used, '.headline p', 'expired'));
    await button(used, 'Sign in').click();
    say('and leads to the sign-in page', await sees(used, '.headline h1', 'Sign in'));
    const refused = await open(browser, '?error=no_account');
    say('the provider page tells why', await sees(refused, '.headline p', 'Ask for an invite'));
    say('the reason leaves the address', !refused.url().includes('error'), refused.url());
    const agent = await open(browser, 'agent?client_id=Codex');
    say('an agent asks to sign in first', await sees(agent, '.headline p', 'to connect an agent'));
    await signIn(agent, 'Sam').catch(() => {});
  },
  async rights(browser) {
    await serve('--state', 'login');
    const [owner, guest] = await Promise.all([open(browser), open(browser)]);
    await signIn(owner, 'Alex');
    await signIn(guest, 'Kim');
    await guest.locator('.me').click();
    await guest.getByRole('menuitem').first().waitFor();
    const entries = await guest.getByRole('menuitem').allTextContents();
    say('a guest only has the own entries', entries.map((one) => one.trim()).join() === 'Account,Sign out', entries);
    await guest.keyboard.press('Escape');
    for (const view of ['settings', 'access', 'log']) {
      await guest.evaluate((to) => void (location.hash = `#home/${to}`), view);
      say(`${view} tells why it is locked`, await sees(guest, '.sheet .locked', 'Manage access'));
      await guest.keyboard.press('Escape');
      await guest.locator('.sheet').waitFor({ state: 'detached' });
    }
    await guest.evaluate(() => void (location.hash = '#home/needs'));
    await guest.locator('.sheet').waitFor();
    say('a guest can not mute', (await button(guest, 'Mute alerts').count()) === 0);
    await owner.evaluate(() => void (location.hash = '#home/access/kim'));
    await owner.getByRole('radio', { name: /^Member/ }).click();
    say(
      'a new level works at once in the other browser',
      await until(async () => (await button(guest, 'Mute alerts').count()) === 1),
    );
    await button(owner, 'Pause access').click();
    say('pausing signs the other one out', await sees(guest, '.headline h1', 'Sign in'));
  },
  async below(browser) {
    await serve('--state', 'login');
    const page = await open(browser);
    await signIn(page, 'Alex');
    say('the site works below a path', page.url().startsWith(`${origin}/lab/`), page.url());
    await page.evaluate(() => void (location.hash = '#home/access/sam'));
    say('windows and data too', await sees(page, '.up-pane', 'Member'));
    const broken = await page.evaluate(
      () => [...document.querySelectorAll('img')].filter((one) => one.complete && !one.naturalWidth).length,
    );
    say('and logos', broken === 0, broken);
  },
  wide: (browser) =>
    fits(browser, [
      [1443, 763, 1.33],
      [1440, 900, 1],
    ]),
  narrow: (browser) =>
    fits(browser, [
      [834, 1112, 1],
      [390, 844, 2],
    ]),
};

const browser = await chromium.launch({
  ...(process.env.CHROMIUM && { executablePath: process.env.CHROMIUM }),
  args: ['--disable-gpu'],
});
const limit = setTimeout(() => {
  say(`${part} took too long`, false);
  process.exit(1);
}, 55_000);
try {
  await parts[part]!(browser);
} catch (error) {
  say(`${part} stopped: ${(error as Error).message.split('\n').slice(0, 3).join(' ')}`, false);
  const pages = browser.contexts().flatMap((context) => context.pages());
  if (process.env.SHOTS)
    for (const [i, page] of pages.entries())
      await page.screenshot({ path: `${process.env.SHOTS}/${part}-${i}.png` }).catch(() => {});
}
clearTimeout(limit);
await browser.close();
console.log(failed ? `${failed} failed` : `${part}: all good`);
process.exit(failed ? 1 : 0);
