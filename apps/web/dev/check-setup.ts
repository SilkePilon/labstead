import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { type Browser, type BrowserContextOptions, chromium, type Page } from '@playwright/test';

const names = ['claim', 'passkey', 'keys', 'import', 'missing', 'skip', 'plugins', 'phone', 'readings', 'own'] as const;
type Part = (typeof names)[number];
const PASSWORD = 'correct horse battery';
const WAIT = 15_000;
let failed = 0;
const servers = new Set<ChildProcess>();
process.once('exit', () => {
  for (const server of servers) server.kill();
});
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => process.exit(1));

const file = fileURLToPath(new URL('./server.ts', import.meta.url));
async function serve(part: Part, ...options: string[]) {
  const port = Number(process.env.PORT ?? 7820) + names.indexOf(part);
  const server = spawn(process.execPath, [file, '--port', String(port), '--still', ...options], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  servers.add(server);
  await Promise.race([
    once(server.stdout!, 'data'),
    once(server, 'exit').then(() => Promise.reject(new Error(`The test server could not start on port ${port}`))),
  ]);
  return port;
}
const sayFor =
  (part: Part) =>
  (name: string, ok: boolean, more: unknown = '') => {
    if (!ok) failed++;
    console.log(ok ? 'ok  ' : 'FAIL', `${part}: ${name}`, ok ? '' : JSON.stringify(more));
  };
type Say = ReturnType<typeof sayFor>;
const open = async (browser: Browser, say: Say, address: string, options: BrowserContextOptions = {}) => {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
    ...options,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(WAIT);
  page.on('pageerror', (error) => say(`page error: ${error.message}`, false));
  page.on(
    'console',
    (message) =>
      message.type() === 'error' &&
      !/Failed to load resource/.test(message.text()) &&
      say(`console: ${message.text().slice(0, 300)}`, false),
  );
  await page.goto(address);
  return page;
};
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, ...(typeof name === 'string' && { exact: true }) }).first();
const seen = (page: Page, selector: string, text?: string | RegExp) =>
  page
    .locator(selector, text ? { hasText: text } : {})
    .first()
    .waitFor()
    .then(
      () => true,
      () => false,
    );
const at = (page: Page, step: string) => seen(page, `.setup[data-step=${step}]`);
const jump = async (page: Page, step: string) => {
  await page.waitForFunction(() => !document.querySelector('.setup.leaving'));
  for (let i = 0; i < 12 && (await page.locator('.setup').getAttribute('data-step')) !== step; i++) {
    const before = await page.locator('.setup').getAttribute('data-step');
    await button(page, 'Next').click();
    await page.locator(`.setup:not([data-step=${before}])`).waitFor();
  }
};
const applied = (page: Page) =>
  page.evaluate(() => fetch('/api/call/dev.applied', { method: 'POST', body: '{}' }).then((answer) => answer.json()));

const parts: Record<Part, (browser: Browser, say: Say) => Promise<void>> = {
  async claim(browser, say) {
    const port = await serve('claim', '--state', 'claim', '--code');
    const page = await open(browser, say, `http://127.0.0.1:${port}/`);
    await page.getByRole('switch').click();
    await page.getByLabel('Name', { exact: true }).fill('Alex');
    say('http explains why there is no passkey', await seen(page, '.you-why', 'https'));
    await page.getByLabel('Setup code').fill('wrong');
    await page.getByLabel(/^Password/).fill('short');
    say('a short password can not be saved', await button(page, 'Save password').isDisabled());
    await page.getByLabel(/^Password/).fill(PASSWORD);
    await page.keyboard.press('Enter');
    say('a wrong code is explained', await seen(page, '.headline p', 'not correct'));
    await page.getByLabel('Setup code').fill('setup-code');
    await page.getByLabel(/^Password/).press('Enter');
    say('the platform comes next', await at(page, 'platform'));
    say('the platform is found', await seen(page, '.scan-says h2', 'Docker'));
    say('with its numbers', (await page.locator('.scan-says dd').count()) === 3);
    await button(page, 'Next').click();
    say('apps are counted', await seen(page, '.headline h1', '19 apps'));
    await page.reload();
    say('a reload stays at the same step', await at(page, 'discovery'));
    await button(page, 'Search network').click();
    say('the network search finds a device', await seen(page, '.lab-found', 'Proxmox VE'));
    await jump(page, 'plugins');
    say('standard plugins stand first', /^Machines/.test(await page.locator('.plug').first().innerText()));
    say('and say what they start', await seen(page, '.plug.broad[aria-pressed=true]', 'helper container'));
    const cut = (selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((node) => node.scrollHeight - node.clientHeight);
    say('the whole sentence is visible', (await cut('.plug.broad .plug-what')) <= 1);
    await page.locator('.plug', { hasText: 'System updates' }).click();
    const turned = async (id: string) =>
      ((await applied(page)) as { name: string; input: { id?: string; on?: boolean } }[]).some(
        ({ name, input }) => name === 'plugins.turn' && input.id === id && input.on,
      );
    say('they are not switched on yet', !(await turned('machines')));
    say('detected plugins are chosen', await seen(page, '.plug[aria-pressed=true]', 'Jellyfin'));
    await page.locator('.plug', { hasText: 'Nextcloud' }).click();
    await page.locator('.setup-tabs [data-value=platform]').click();
    say('going back shows the platform again', await seen(page, '.scan-says h2', 'Docker'));
    await page.locator('.setup-tabs [data-value=plugins]').click();
    say('and keeps the choice', await seen(page, '.plug[aria-pressed=false]', 'Nextcloud'));
    const updates = async () =>
      ((await applied(page)) as { name: string; input: Record<string, string> }[]).filter(({ name }) =>
        name.startsWith('updates.'),
      );
    await jump(page, 'updates');
    say('the updater is found', await seen(page, '.keeper', 'Watchtower'));
    say('Next switched on what was chosen', (await turned('machines')) && !(await turned('system')));
    say('nothing is changed before the choice', !(await updates()).length, await updates());
    await button(page, 'Next').click();
    await at(page, 'assistant');
    const calls = await updates();
    say(
      'the choice takes over and sets the rules',
      calls[0]?.input.from === 'watchtower' && calls[1]?.input.small === 'auto' && calls[1]?.input.major === 'manual',
      calls,
    );
    await button(page, 'Continue without AI').click();
    await at(page, 'pages');
    await button(page, 'Mint').click();
    await page.getByRole('switch', { name: 'Storage' }).click();
    await button(page, 'Finish setup').click();
    say('the board opens', await seen(page, '.grid'));
    say('without the page that was off', (await page.locator('.dock [data-value=storage]').count()) === 0);
    say('and without AI', (await page.locator('.ask').count()) === 0);
  },
  async passkey(browser, say) {
    const port = await serve('passkey', '--state', 'claim');
    const page = await open(browser, say, `http://localhost:${port}/`);
    const devices = await page.context().newCDPSession(page);
    await devices.send('WebAuthn.enable');
    await devices.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
    await page.getByRole('switch').waitFor();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Space');
    await page.getByLabel('Name', { exact: true }).waitFor();
    await page.getByLabel('Name', { exact: true }).focus();
    await page.keyboard.type('Alex');
    await page.keyboard.press('Enter');
    say('a passkey is enough', await at(page, 'platform'));
    await page.locator('.scan-says h2').waitFor();
    for (const step of ['discovery', 'import', 'plugins', 'credentials', 'updates', 'assistant', 'pages']) {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press('Enter');
      say(`Enter goes on to ${step}`, await at(page, step));
      await page.waitForFunction(() => !document.querySelector('.setup.leaving'));
    }
    await button(page, 'Finish setup').focus();
    await page.keyboard.press('Enter');
    say('and finishes', await seen(page, '.grid'));
  },
  async keys(browser, say) {
    const port = await serve('keys', '--state', 'setup');
    const page = await open(browser, say, `http://127.0.0.1:${port}/`);
    await page.locator('.scan-says h2').waitFor();
    await jump(page, 'plugins');
    await page.locator('.picks-bar input').fill('github');
    await page.locator('.plug', { hasText: 'GitHub' }).click();
    await jump(page, 'credentials');
    const card = (name: string) => page.locator('.key').filter({ hasText: name });
    await card('Sonarr').getByRole('button', { name: 'Use key from Sonarr' }).click();
    say('reading a key asks first', await seen(page, '.ask-key', 'Read the key'));
    await card('Sonarr').getByRole('button', { name: 'Use key' }).click();
    say('the key of the app is used', await seen(page, '.key.on', 'Sonarr'));
    const jellyfin = card('Jellyfin');
    await jellyfin.getByLabel('API key').fill('wrong');
    await page.keyboard.press('Enter');
    say('a wrong key is explained', await seen(page, '.key-fault', 'does not accept this key'));
    await jellyfin.getByRole('button', { name: 'Get API key' }).click();
    const link = page.getByRole('link', { name: 'Open Jellyfin' });
    say(
      'the guide opens the page of the own app',
      /^https?:\/\/.+\/web\/#\/dashboard\/keys$/.test((await link.getAttribute('href')) ?? ''),
      await link.getAttribute('href'),
    );
    await page.keyboard.press('Escape');
    await jellyfin.getByLabel('API key').fill('good-key');
    await jellyfin.getByRole('button', { name: 'Connect Jellyfin' }).click();
    say('a good key connects', await seen(page, '.key.on', 'Jellyfin'));
    await card('Home Assistant').getByRole('button', { name: 'Join network smart_home' }).click();
    say('a network can be joined', await seen(page, '.key', /Home Assistant[\s\S]*Get access token/));
    await card('GitHub').getByRole('button', { name: 'Sign in with GitHub' }).click();
    say('signing in shows a code', await seen(page, '.sign-code', 'WDJB-MJHT'));
    say('and continues by itself', await seen(page, '.key.on', 'GitHub'));
    await page.reload();
    say('a reload keeps the connections', await seen(page, '.key.on', 'Jellyfin'));
  },
  async import(browser, say) {
    const port = await serve('import', '--state', 'setup', '--lab', 'calm');
    const page = await open(browser, say, `http://127.0.0.1:${port}/`);
    await page.locator('.scan-says h2').waitFor();
    await jump(page, 'import');
    say('what comes over is listed', await seen(page, '.import-rows', '1 uptime check'));
    await page.locator('.import summary').click();
    say('and what does not', await seen(page, '.import details li', 'Nextcloud: Password not accepted'));
    await button(page, 'Import').click();
    say('the import is done', await seen(page, '.import-body', '1 connection'));
    await jump(page, 'updates');
    say('manual updates are the other choice', await seen(page, '.keeper', 'Manual updates'));
    await page.locator('.keeper', { hasText: 'Manual updates' }).click();
    await button(page, 'Next').click();
    await at(page, 'assistant');
    const rules = ((await applied(page)) as { name: string; input: Record<string, string> }[]).find(
      ({ name }) => name === 'updates.rules',
    );
    say('manual stays manual', rules?.input.small === 'manual' && rules.input.major === 'manual', rules);
  },
  async missing(browser, say) {
    const port = await serve('missing', '--state', 'setup', '--lab', 'missing');
    const page = await open(browser, say, `http://127.0.0.1:${port}/`);
    say('no platform is said', await seen(page, '.headline h1', 'No platform detected'));
    say('with the line to add', await seen(page, '.lack .line', '/var/run/docker.sock'));
    await page.getByRole('radio', { name: 'Kubernetes' }).click();
    say('every platform has its own steps', await seen(page, '.lack .line', 'helm install'));
    await page.getByRole('radio', { name: 'Proxmox VE' }).click();
    say('a platform with an address has fields', await seen(page, '.in-place input[aria-label="API token"]'));
    await page.getByRole('radio', { name: 'Docker' }).click();
    await button(page, 'Check again').click();
    say('checking again finds it', await seen(page, '.scan-says h2', 'Docker'));
  },
  async skip(browser, say) {
    const port = await serve('skip', '--state', 'setup', '--lab', 'missing');
    const page = await open(browser, say, `http://127.0.0.1:${port}/`);
    await page.locator('.choose').waitFor();
    await jump(page, 'credentials');
    say('every step works without a platform', await seen(page, '.keys-none'));
    await button(page, 'Skip setup').click();
    say('skipping opens the site', await seen(page, '.dock[aria-label=Pages]'));
  },
  async plugins(browser, say) {
    const port = await serve('plugins', '--plugins', 'many');
    const page = await open(browser, say, `http://127.0.0.1:${port}/#home/plugins`);
    const sheet = page.locator('.sheet');
    const go = (to: string) => page.evaluate((hash) => void (location.hash = hash), `#home/${to}`);
    const tab = (name: string) => sheet.getByRole('button', { name, exact: true }).click();
    say('a new app is a quiet notice', await seen(page, '.notice', 'Jellyfin found'));
    say('a new permission is a notice', await seen(page, '.notice', 'connect to files.example.com'));
    await tab('Decline');
    await sheet.locator('.notice', { hasText: 'files.example.com' }).waitFor({ state: 'detached' });
    await tab('Ignore');
    await sheet.locator('.notice').first().waitFor({ state: 'detached' });
    await sheet.getByLabel('Search plugins').fill('zzz');
    say('search can find nothing', await seen(page, '.sheet .none', 'No results'));
    await sheet.getByLabel('Search plugins').fill('');
    await tab('Available');
    await tab('Enable Nextcloud');
    say('a plugin that needs a key asks for it at once', await seen(page, '.sheet input[aria-label="App password"]'));
    await tab('Back');
    await tab('Enabled');
    say('and is enabled', await seen(page, '.plug.on', 'Nextcloud'));
    await tab('Available');
    await tab('Open GitHub');
    await sheet.getByRole('switch').click();
    say('the switch in the window does the same', await seen(page, '.sheet .sign-in', 'Sign in with GitHub'));
    await tab('Back');
    await tab('Custom');
    await sheet.getByLabel(/^Folder on the server/).fill('https://git.example.com/alex/pool');
    await tab('Add');
    say('mistakes in an own plugin are shown', await seen(page, '.own-fault', 'line 9: unknown field'));

    await go('plugin/sonarr/may');
    const right = sheet.locator('.plug-rights li', { hasText: 'Remove items' });
    await right.getByRole('button', { name: 'Block' }).click();
    say('a permission can be blocked', await right.locator('[data-value=block][aria-pressed=true]').isVisible());
    await tab('Settings');
    say('both connections are shown', (await sheet.locator('.set-card[aria-label^=Sonarr]').count()) === 2);
    say('with the reason', await seen(page, '.set-card', 'does not accept this key'));
    await sheet.locator('.set-card[aria-label=Refresh]').getByRole('button', { name: '1m' }).click();
    say('the refresh changes', await seen(page, '.set-card[aria-label=Refresh] .big', '60'));
    await sheet.getByLabel('For example').or(sheet.getByLabel('Days ahead')).fill('99');
    await page.keyboard.press('Enter');
    say('a wrong setting is explained', await seen(page, '.option-field .warn-text', 'ends at 60'));
    await sheet.getByLabel('Days ahead').fill('30');
    await page.keyboard.press('Enter');
    await sheet.getByRole('switch', { name: 'Specials' }).click();
    const settings = await page.evaluate(async () => {
      const boot = await (await fetch('/api/boot')).json();
      return boot.plugins.find((one: { id: string }) => one.id === 'sonarr').settings;
    });
    say('own settings are saved', settings.days === 30 && settings.specials === true, settings);

    await go('plugin/telegram/may');
    say(
      'a declined version can still be approved',
      await seen(page, '.sheet .notice', /Declined[\s\S]*stays installed/),
    );
    await tab('Approve update');
    await sheet.locator('.notice').waitFor({ state: 'detached' });

    await go('plugin/proxmox/set');
    say('a changed certificate shows both', await seen(page, '.changed-trust', /A1B2C3D4[\s\S]*908F7E6D/));
    await tab('Accept new certificate');
    await tab('Confirm');
    say('accepting connects again', await seen(page, '.set-card .big', 'Connected'));
    await sheet.getByRole('button', { name: 'Disconnect' }).click();
    await tab('Confirm');
    say('a connection can be removed', await seen(page, '.set-card .big', 'Not connected'));

    await go('plugin/docker/adds');
    const before = await page.locator('.grid [data-widget]').count();
    await sheet.getByRole('button', { name: 'Add Memory' }).click();
    await sheet.waitFor({ state: 'detached' });
    say('a widget is put on the page', (await page.locator('.grid [data-widget]').count()) === before + 1);

    await go('plugin/pool-heater/set');
    await tab('Remove plugin');
    await tab('Confirm');
    await sheet.waitFor({ state: 'detached' });
    await go('plugin/pool-heater');
    say('an own plugin can be removed', await seen(page, '.sheet .none', 'not installed'));
  },
  async readings(browser, say) {
    const port = await serve('readings', '--state', 'setup', '--lab', 'bare');
    const page = await open(browser, say, `http://127.0.0.1:${port}/`);
    await page.locator('.scan-says h2').waitFor();
    await button(page, 'Skip setup').click();
    await page.locator('.grid').waitFor();
    const card = page.locator('[data-widget*=memory]').first();
    say('a card without readings offers to turn them on', await seen(page, '.grid .waits', 'Machine readings are off'));
    await card.getByRole('button', { name: /^Turn on/ }).click();
    say('the window says what starts', await seen(page, '.sheet .notice', 'helper container'));
    await page.locator('.sheet .notice').getByRole('button', { name: 'Turn on' }).click();
    await page.locator('.sheet .notice').waitFor({ state: 'detached' });
    await page.keyboard.press('Escape');
    say('and the card shows them', await seen(page, '[data-widget*=memory] .big', /\d+/));
    say('no card is off', (await page.locator('.grid .waits', { hasText: 'readings' }).count()) === 0);
  },
  async own(browser, say) {
    const port = await serve('own', '--plugins', 'many');
    const page = await open(browser, say, `http://127.0.0.1:${port}/#home/plugins/-/own`);
    const file = page.locator('.own-file-pick input');
    await file.waitFor({ state: 'attached' });
    const pool = (text: string) => ({ name: 'pool.yaml', mimeType: 'text/yaml', buffer: Buffer.from(text) });
    await file.setInputFiles(pool('name: Pool'));
    say('a mistake in a file is shown', await seen(page, '.own-fault', 'pool.yaml: "id" is missing'));
    await file.setInputFiles(pool('id: pool-heater'));
    say('a known id is explained', await seen(page, '.own-fault', 'already uses the id'));
    await button(page, 'Replace plugin').click();
    say('and can be replaced', await seen(page, '.sheet .plug-rights'));
  },
  async phone(browser, say) {
    const port = await serve('phone', '--state', 'setup');
    const page = await open(browser, say, `http://127.0.0.1:${port}/`, {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    await page.locator('.scan-says h2').waitFor();
    for (const step of ['platform', 'discovery', 'import', 'plugins', 'credentials', 'updates', 'assistant', 'pages']) {
      await jump(page, step);
      await page.waitForTimeout(200);
      if (step === 'plugins')
        say(
          'the sentence about the helper fits',
          await page
            .locator('.plug.broad .plug-what')
            .first()
            .evaluate((node) => node.scrollHeight - node.clientHeight <= 1),
        );
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      const over = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('.setup-body button, .setup-body b, .setup-body input')]
          .filter((node) => node.offsetParent && node.getBoundingClientRect().right > innerWidth + 1)
          .map((node) => node.textContent || node.getAttribute('aria-label')),
      );
      say(`${step} fits`, wide <= 0 && !over.length, { wide, over });
      const covered = () =>
        page.evaluate(() => {
          const tab = document.querySelector('.setup-tabs [aria-pressed=true]')!.getBoundingClientRect();
          return tab.right > document.querySelector('.dock-end')!.getBoundingClientRect().left + 1;
        });
      await page.waitForTimeout(400);
      say(`${step} is not covered in the bar`, !(await covered()));
    }
  },
};

const wanted = process.argv.slice(2) as Part[];
const list = wanted.length ? wanted : [...names];
const AT_ONCE = 3;
const browser = await chromium.launch({
  ...(process.env.CHROMIUM && { executablePath: process.env.CHROMIUM }),
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const work = async () => {
  for (let part = list.shift(); part; part = list.shift()) {
    const say = sayFor(part);
    await parts[part](browser, say).catch((error: Error) =>
      say('stopped', false, error.message.split('\n').slice(0, 8)),
    );
  }
};
await Promise.all(Array.from({ length: AT_ONCE }, work));
await browser.close();
console.log(failed ? `${failed} failed` : 'All good');
process.exit(failed ? 1 : 0);
