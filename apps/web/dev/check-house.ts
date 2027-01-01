import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { type Browser, chromium, type Page } from '@playwright/test';

const names = ['actions', 'lights', 'windows', 'cards', 'states'];
const part = process.argv[2] ?? 'actions';
const first = Number(process.env.PORT) || 7610 + Math.max(0, names.indexOf(part)) * 5;
const servers = new Set<ChildProcess>();
async function serve(offset: number, ...options: string[]) {
  const file = fileURLToPath(new URL('./server.ts', import.meta.url));
  const server = spawn(process.execPath, [file, '--port', String(first + offset), ...options], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  servers.add(server);
  await once(server.stdout!, 'data');
  return server;
}
const stopAll = () => {
  for (const server of servers) server.kill();
};
for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.once(signal, () => {
    stopAll();
    process.exit(1);
  });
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
async function open(browser: Browser, hash: string, offset = 0, size: [number, number] = [1440, 900]) {
  const [width, height] = size;
  const phone = width < 600;
  const context = await browser.newContext({
    viewport: { width, height },
    reducedMotion: 'reduce',
    hasTouch: phone,
    isMobile: phone,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (error) => say(`page error in ${hash}: ${error.message}`, false));
  await page.goto(`http://127.0.0.1:${first + offset}/#${hash}`);
  await page.locator('.grid, .sign, .sheet').first().waitFor();
  return page;
}
const sheet = (page: Page) => page.locator('.sheet');
const row = (page: Page, name: string) =>
  sheet(page)
    .locator('.task', { has: page.locator('b', { hasText: new RegExp(`^${name}$`) }) })
    .first();
const press = (page: Page, name: string, button: string) =>
  row(page, name).getByRole('button', { name: button, exact: true }).click();
const gone = (page: Page, name: string) => until(async () => (await row(page, name).count()) === 0);
const visit = async (page: Page, hash: string) => {
  await page.evaluate((next) => {
    location.hash = next;
  }, hash);
  await sheet(page).waitFor();
};
const shows = (page: Page, text: string | RegExp) =>
  until(async () => {
    const all = (await sheet(page).innerText()).replaceAll('\n', ' ');
    return typeof text === 'string' ? all.includes(text) : text.test(all);
  });

const singles = [
  'queue',
  'missing',
  'requests',
  'streams',
  'coming',
  'lights',
  'sensors',
  'cameras',
  'printer',
  'vpn',
  'adblock',
  'network',
  'certificates',
  'visitors',
  'sites',
  'public',
  'posts',
  'automations',
  'agents',
  'synced',
  'quotas',
  'stats',
];
const details = ['light/living', 'sensor/living-t', 'device/laptop', 'device/parents', 'site/blog', 'stat/immich-1'];
const bare = ['light/one', 'sensor/one', 'device/one', 'site/one', 'printer/one', 'vpn/one'];
const pages = ['watch', 'rooms', 'net', 'web', 'work'];

const windowFit = (page: Page) =>
  page.evaluate(() => {
    const body = document.querySelector<HTMLElement>('.view-body')!;
    const box = document.querySelector('.sheet')!.getBoundingClientRect();
    const wide = [...document.querySelectorAll<HTMLElement>('.sheet button, .sheet h3, .sheet b, .sheet input')]
      .filter((node) => !node.closest('.tabs'))
      .filter((node) => {
        const own = node.getBoundingClientRect();
        return own.width > 0 && (own.right > box.right + 1 || own.left < box.left - 1);
      })
      .map((node) => node.textContent?.slice(0, 40));
    return { wide, sideways: body.scrollWidth - body.clientWidth };
  });
const cardFit = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.tile')].flatMap((tile) => {
      const box = tile.getBoundingClientRect();
      const name = tile.querySelector('h3')?.textContent ?? '';
      return [...tile.querySelectorAll<HTMLElement>('.big, .act, .aside, .foot span, .under, .task-side, .foot-act')]
        .filter((node) => {
          const range = document.createRange();
          range.selectNodeContents(node);
          const own = node.matches('.cut') ? node.getBoundingClientRect() : range.getBoundingClientRect();
          return own.width > 0 && (own.right > box.right + 1 || own.bottom > box.bottom + 1);
        })
        .map((node) => `${name}: ${node.textContent?.slice(0, 40)}`);
    }),
  );

const parts: Record<string, (browser: Browser) => Promise<void>> = {
  async actions(browser) {
    await serve(0, '--home', 'house');
    const [media, net, work] = await Promise.all([
      open(browser, 'watch/queue'),
      open(browser, 'net/adblock'),
      open(browser, 'work/automations'),
    ]);
    const onMedia = async () => {
      const page = media;
      await press(page, 'Caminandes', 'Confirm');
      say('a confirmed download leaves the list', await gone(page, 'Caminandes'));
      await sheet(page).getByRole('button', { name: 'Pause all' }).click();
      say('all downloads pause', await shows(page, 'Resume all'));
      await row(page, 'Spring').getByRole('button', { name: 'Actions for Spring' }).click();
      await page.getByRole('menuitem', { name: 'Remove with files' }).click();
      await page.getByRole('menuitem', { name: /Remove with files Spring\?/ }).click();
      say('a download is removed after a second click', await gone(page, 'Spring'));
      await visit(page, 'watch/missing');
      await press(page, 'Elephants Dream', 'Accept');
      say('an accepted item leaves the list', await gone(page, 'Elephants Dream'));
      await visit(page, 'watch/requests');
      await press(page, 'Grid', 'Decline');
      await press(page, 'Wing It!', 'Approve');
      say('requests are decided', await shows(page, /1 pending.*(Approved|Declined)/));
      await visit(page, 'watch/streams');
      await sheet(page).locator('.watch li').first().waitFor();
      await sheet(page).getByRole('button', { name: 'Stop', exact: true }).first().click();
      await sheet(page).getByLabel('Message on the screen').fill('Maintenance in 5 minutes');
      await sheet(page).getByRole('button', { name: 'Stop stream' }).click();
      say('a stream stops with a message', await shows(page, '1 stream'));
      await visit(page, 'watch/coming');
      const fright = sheet(page).getByRole('switch', { name: 'Download Sprite Fright' });
      await fright.click();
      say(
        'a release is downloaded',
        await until(async () => (await fright.getAttribute('data-state')) === 'checked' && (await fright.isEnabled())),
      );
      await visit(page, 'watch/synced');
      await press(page, 'Notes', 'Sync now');
      say('a folder syncs again', await shows(page, 'left to sync'));
    };
    const onNetwork = async () => {
      const page = net;
      await sheet(page).getByRole('button', { name: 'Pause', exact: true }).click();
      say('ad blocking pauses', await shows(page, 'Paused'));
      await sheet(page).getByRole('button', { name: 'Paused', exact: true }).click();
      say('ad blocking resumes', await until(() => sheet(page).getByRole('button', { name: 'Pause' }).isVisible()));
      await sheet(page).getByLabel('Domain', { exact: true }).fill('https://ads.example.com/a');
      const rule = sheet(page).locator('.domain-rule');
      await rule.getByRole('button', { name: 'Block' }).click();
      say(
        'an address becomes a blocked domain',
        await until(async () => (await rule.locator('[data-state=done]').count()) === 1),
      );
      await visit(page, 'net/vpn');
      await press(page, 'Amsterdam', 'Switch');
      say(
        'the vpn changes its server',
        await until(async () => (await row(page, 'Amsterdam').innerText()).includes('Active')),
      );
      await visit(page, 'net/device/laptop');
      const app = sheet(page).getByRole('switch', { name: 'Syncthing' });
      await app.click();
      say('a device gets access to an app', await shows(page, '3 of 3 apps'));
      await sheet(page).getByRole('switch', { name: 'Network access' }).click();
      say('a device is blocked', await shows(page, 'Access is disabled'));
      await visit(page, 'net/certificates');
      await press(page, 'printer.home.example', 'Renew');
      say('a certificate is renewed', await shows(page, /(89|90) days/));
      await visit(page, 'web/public');
      await press(page, 'FreshRSS', 'Make private');
      await press(page, 'FreshRSS', 'Confirm');
      say('a public app becomes private', await gone(page, 'FreshRSS'));
    };
    const onWork = async () => {
      const page = work;
      await press(page, 'Email to documents', 'Retry');
      say('a failed automation succeeds', await shows(page, 'runs today'));
      const off = sheet(page).getByRole('switch', { name: 'Morning news' });
      await off.click();
      say(
        'an automation is disabled',
        await until(async () => (await row(page, 'Morning news').innerText()).includes('Disabled')),
      );
      await visit(page, 'work/agents');
      await press(page, 'Expand the photo volume', 'Answer');
      await sheet(page).getByLabel('Answer').fill('500 GB');
      await sheet(page).getByRole('button', { name: 'Send' }).click();
      say('an agent gets its answer', await shows(page, '3 running'));
      await visit(page, 'web/posts');
      await press(page, 'Wiring a small rack', 'Publish now');
      await press(page, 'Wiring a small rack', 'Confirm');
      say('a post is published', await shows(page, '2 scheduled'));
      await visit(page, 'rooms/printer/workshop');
      await sheet(page).getByRole('button', { name: 'Pause', exact: true }).click();
      say('a printer pauses', await until(() => sheet(page).getByRole('button', { name: 'Resume' }).isVisible()));
      await visit(page, 'rooms/cameras');
      const record = sheet(page).getByRole('switch', { name: 'Record Garden' });
      await record.click();
      say(
        'a camera records',
        await until(async () => (await record.getAttribute('data-state')) === 'checked' && (await record.isEnabled())),
      );
    };
    await Promise.all([onMedia(), onNetwork(), onWork()]);
  },
  async lights(browser) {
    await serve(0, '--home', 'house');
    const page = await open(browser, 'rooms');
    const card = page.locator('.tile', { has: page.locator('.lamp-card h3', { hasText: 'Kitchen' }) });
    const lamp = card.getByRole('slider');
    const word = () => lamp.getAttribute('aria-valuetext');
    const sent: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/actions.run')) sent.push(request.postData() ?? '');
    });
    await lamp.click();
    say('a light answers at once', await until(async () => (await word()) !== 'Off', 200), await word());
    say('it stays on', await until(async () => (await word()) === '70%', 4000), await word());
    say('no window opens', (await page.locator('.sheet').count()) === 0);
    const box = (await lamp.boundingBox())!;
    const at = (part: number) => [box.x + box.width * part, box.y + box.height / 2] as const;
    sent.length = 0;
    await page.mouse.move(...at(0.9));
    await page.mouse.down();
    await page.mouse.move(...at(0.6), { steps: 6 });
    await page.mouse.move(...at(0.3), { steps: 6 });
    await page.mouse.up();
    say('dragging dims', await until(async () => (await word()) === '30%', 500), await word());
    say('dragging is one action', (await until(async () => sent.length > 0)) && sent.length === 1, sent);
    await lamp.focus();
    await page.keyboard.press('ArrowRight');
    say('keys dim too', await until(async () => (await word()) === '40%'), await word());
    await visit(page, 'rooms/light/living');
    await sheet(page)
      .getByRole('slider', { name: 'Color', exact: true })
      .click({ position: { x: 420, y: 20 } });
    say('a color is set', await until(async () => /#[0-9A-F]{6}/.test(await sheet(page).innerText())));
    await sheet(page)
      .getByRole('slider', { name: 'Color temperature' })
      .click({ position: { x: 500, y: 20 } });
    say('white replaces the color', await shows(page, /Color White/));
    await visit(page, 'rooms/lights');
    await sheet(page).getByRole('button', { name: 'Turn all off' }).click();
    say('all lights go off', await shows(page, 'All off'));
    const scene = sheet(page).getByRole('button', { name: 'Start Movie night' });
    await scene.click();
    say('a scene starts', await until(async () => (await scene.getAttribute('aria-busy')) === 'false'));
  },
  async windows(browser) {
    await Promise.all([
      serve(0, '--home', 'house', '--still'),
      serve(1, '--home', 'house-many', '--still'),
      serve(2, '--home', 'house-one', '--still'),
      serve(3, '--home', 'house-none', '--still'),
    ]);
    const look = async (offset: number, size: [number, number], list: string[]) => {
      const page = await open(browser, `watch/${list[0]}`, offset, size);
      const bad: unknown[] = [];
      for (const view of list) {
        await visit(page, `watch/${view}`).catch((error) => bad.push({ view, text: String(error).slice(0, 400) }));
        await page.waitForTimeout(260);
        const fit = await windowFit(page).catch((error) => ({ wide: [String(error)], sideways: 0 }));
        if (fit.wide.length || fit.sideways > 0) bad.push({ view, ...fit });
        if (/undefined|NaN|Infinity|Invalid|Not available/.test(await sheet(page).innerText()))
          bad.push({ view, text: (await sheet(page).innerText()).slice(0, 300) });
      }
      const home = ['house', '200 items', 'one item', 'no items'][offset];
      say(`${list.length} windows fit in ${size.join('x')}, ${home}`, !bad.length, bad);
      await page.context().close();
    };
    const sizes: [number, number][] = [
      [1440, 900],
      [834, 1112],
      [390, 844],
    ];
    const jobs = sizes.flatMap((size) => [
      () => look(0, size, [...singles, ...details]),
      () => look(1, size, singles),
      () => look(2, size, [...singles, ...bare]),
      () => look(3, size, singles),
    ]);
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let job = jobs.shift(); job; job = jobs.shift()) await job();
      }),
    );
  },
  async cards(browser) {
    await Promise.all([
      serve(0, '--home', 'house', '--still'),
      serve(1, '--home', 'house-many', '--still'),
      serve(2, '--home', 'house-one', '--still'),
      serve(3, '--home', 'house-none', '--still'),
    ]);
    const look = async (offset: number, size: [number, number]) => {
      const bad: string[] = [];
      for (const name of pages) {
        const page = await open(browser, name, offset, size);
        await page.waitForTimeout(900);
        bad.push(...(await cardFit(page)));
        const text = await page.locator('.grid').innerText();
        if (/undefined|NaN|Infinity|Invalid|Widget error/.test(text)) bad.push(`${name} has a broken text`);
        await page.context().close();
      }
      const home = ['house', '200 items', 'one item', 'no items'][offset];
      say(`cards fit in ${size.join('x')}, ${home}`, !bad.length, bad);
    };
    const sizes: [number, number][] = [
      [1920, 1015],
      [834, 1112],
      [390, 844],
    ];
    const jobs = sizes.flatMap((size) => [0, 1, 2, 3].map((offset) => () => look(offset, size)));
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let job = jobs.shift(); job; job = jobs.shift()) await job();
      }),
    );
  },
  async states(browser) {
    const [server] = await Promise.all([
      serve(0, '--home', 'house'),
      serve(1, '--home', 'house', '--may', 'none'),
      serve(2, '--home', 'house-one'),
    ]);
    const few = await open(browser, 'net/adblock', 2);
    say('devices come from the plugin when no device has counts', await shows(few, /Kitchen speaker 1,097/));
    await few.context().close();
    const guest = await open(browser, 'watch/queue', 1);
    const offers = async (view: string) => {
      await visit(guest, view);
      await guest.waitForTimeout(200);
      return sheet(guest).evaluate((node) =>
        [...node.querySelectorAll('.act:not(.still), [role=switch]:not(:disabled), .view-foot button')].map(
          (one) => one.textContent || one.getAttribute('aria-label'),
        ),
      );
    };
    const allowed = new Set(['Open', 'View app', 'View Immich']);
    const left: string[] = [];
    for (const view of [...singles, ...details])
      left.push(...(await offers(`watch/${view}`)).filter((one) => !allowed.has(one!)).map((one) => `${view}: ${one}`));
    say('without permission no window offers an action', !left.length, left);
    await guest.keyboard.press('Escape');
    for (const name of pages) {
      await guest.evaluate((next) => {
        location.hash = next;
      }, name);
      await guest.waitForTimeout(700);
      left.push(...(await guest.locator('.tile .act').allInnerTexts()).map((one) => `${name}: ${one}`));
    }
    say('without permission no card offers an action', !left.length, left);
    const page = await open(browser, 'rooms');
    await page.locator('.lamp').first().waitFor();
    await page.waitForTimeout(1500);
    const lines = async () => (await page.locator('.tile .big, .tile .lamp').allInnerTexts()).length;
    const before = await lines();
    server.kill();
    say('a lost connection is told', await until(() => page.locator('.grid[data-lost]').isVisible(), 12_000));
    say('the last values stay', (await lines()) === before, { before, after: await lines() });
    const lamp = page.locator('.lamp', { hasText: 'Kitchen' }).first();
    await lamp.click();
    say('a light that cannot be reached goes back', await until(async () => (await lamp.innerText()).includes('Off')));
  },
};

const executablePath = process.env.CHROMIUM;
const browser = await chromium.launch({
  ...(executablePath && { executablePath }),
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  await parts[part]!(browser);
} catch (error) {
  say(`${part} stopped: ${(error as Error).message.split('\n').slice(0, 12).join(' ')}`, false);
}
await browser.close();
stopAll();
process.exit(failed ? 1 : 0);
