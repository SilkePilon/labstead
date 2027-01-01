import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { type Browser, type BrowserContextOptions, chromium, type Page } from '@playwright/test';

const port = Number(process.env.PORT ?? 7591);
const address = process.env.ADDRESS ?? `http://127.0.0.1:${port}/`;
if (!process.env.ADDRESS) {
  const file = fileURLToPath(new URL('./server.ts', import.meta.url));
  const child = spawn(process.execPath, [file, '--port', String(port), '--still'], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  process.once('exit', () => child.kill());
  for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => process.exit(1));
  await Promise.race([
    once(child.stdout!, 'data'),
    once(child, 'exit').then(() => Promise.reject(new Error(`The test server could not start on port ${port}`))),
  ]);
}

let failed = 0;
const say = (name: string, ok: boolean, more: unknown = '') => {
  if (!ok) failed++;
  console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(more));
};
const open = async (browser: Browser, options: BrowserContextOptions = {}) => {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
    ...options,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (error) => say(`page error: ${error.message}`, false));
  page.on(
    'console',
    (message) =>
      message.type() === 'error' &&
      !/Failed to load resource|WebSocket/.test(message.text()) &&
      say(`console: ${message.text().slice(0, 300)}`, false),
  );
  await page.goto(address);
  await page.locator('.grid').waitFor();
  return page;
};
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).first();
const ask = async (page: Page, text: string) => {
  await page.locator('.ask textarea').fill(text);
  await page.keyboard.press('Enter');
};
const see = async (page: Page, name: string, selector: string, text?: string | RegExp) => {
  const found = page.locator(selector, text ? { hasText: text } : {}).first();
  const ok = await found.waitFor().then(
    () => true,
    () => false,
  );
  say(name, ok, ok ? '' : await page.locator('.ask, .sheet').allInnerTexts());
};
const until = async (test: () => Promise<boolean>) => {
  for (const end = Date.now() + 4000; Date.now() < end; await new Promise((done) => setTimeout(done, 50)))
    if (await test()) return true;
  return false;
};
const setMode = async (page: Page, from: string, to: string) => {
  await button(page, from).click();
  await page.getByRole('menuitem', { name: to }).click();
};
const close = async (page: Page) => {
  await page.keyboard.press('Escape');
  await page.locator('.ask-card[data-open]').waitFor({ state: 'detached' });
};

const parts: Record<string, (browser: Browser) => Promise<void>> = {
  async chat(browser) {
    const page = await open(browser);
    await page.keyboard.press('/');
    say(
      '"/" puts the cursor in the bar',
      await page.locator('.ask textarea').evaluate((node) => node === document.activeElement),
    );
    await page.keyboard.type('a');
    for (let i = 0; i < 9; i++) await page.keyboard.press('Shift+Enter');
    const tall = async () => (await page.locator('.ask textarea').boundingBox())!.height;
    say('the bar grows to six lines', await until(async () => (await tall()) === 6 * 24 + 36), await tall());
    await page.locator('.ask textarea').fill('');
    await page.keyboard.press('Enter');
    say('an empty question is not sent', (await page.locator('.ask-card[data-open]').count()) === 0);

    await ask(page, 'How is Immich doing?');
    await see(page, 'the answer starts with a sentence', '.turn-lead', /^Immich is running\.$/);
    await see(page, 'a live widget is next to it', '.shown .tile');
    await button(page, '2 steps').click();
    say('the steps can be read', (await page.locator('.turn-list li').count()) === 2);
    await ask(page, 'Check everything');
    await page.locator('.turn-now').last().waitFor();
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    await see(page, 'an answer can be stopped', '.turn', 'Stopped');
    await ask(page, 'Does it fail?');
    await see(page, 'a fault is a sentence', '.turn-lead', 'could not be reached');
    await close(page);
    say('Escape closes the chat', true);

    await ask(page, 'Check everything');
    await page.locator('.turn-now').waitFor();
    await page.waitForFunction(() => sessionStorage.getItem('assistant'));
    await page.reload();
    await see(page, 'the answer continues after a reload', '.turn-lead', 'Everything works.');
    say('the whole answer is there', (await button(page, '6 steps').count()) === 1);
    await close(page);
    await button(page, 'Recent').click();
    await page.getByRole('menuitem', { name: 'How is Immich doing?' }).click();
    await see(page, 'an old chat opens again', '.turn-ask', 'Does it fail?');
    await close(page);
    await page.context().close();
  },
  async cards(browser) {
    const page = await open(browser);
    await ask(page, 'Restart Jellyfin');
    await button(page, 'Approve').click();
    await see(page, 'the answer continues after an approval', '.turn-text', 'it responds again');
    await ask(page, 'Fix the memory limit of Immich');
    await see(page, 'a change shows its lines', '.proposal ins', '3g');
    await button(page, 'Decline').click();
    await see(page, 'a declined change stays away', '.turn-text', 'Nothing was changed');
    await close(page);
    await setMode(page, 'Require approval', 'Read only');
    await ask(page, 'Restart Immich');
    await see(page, 'read only blocks the action', '.proposal fieldset:disabled');
    await button(page, 'Allow with approval').click();
    await page.locator('.proposal fieldset:not(:disabled) .act').click();
    await see(
      page,
      'the same card works after that',
      '.proposal .act[data-state=done], .proposal .act[data-state=busy]',
    );
    await close(page);
    await page.evaluate(() => (location.hash = '#home/assistant'));
    await page.locator('.sheet .row', { hasText: 'runs out of memory' }).click();
    await see(page, 'a report shows the proposed change', '.sheet .report ins', '3g');
    await page.locator('.sheet').getByRole('button', { name: 'Approve' }).click();
    await see(page, 'a report can be approved', '.sheet .proposal-state', 'Done');
    await page.context().close();
  },
  async maker(browser) {
    const page = await open(browser);
    await ask(page, 'Make a widget of memory');
    await see(page, 'a question about a widget opens the maker', '.maker-stage .tile', 'Top memory');
    await button(page, 'Show as list').click();
    await see(page, 'a change is drawn', '.maker-stage .made-rows');
    await button(page, 'Large').click();
    say(
      'the size can be chosen',
      await until(async () => (await page.locator('.maker-stage .tile').boundingBox())!.height > 300),
    );
    await button(page, 'Add to Home').click();
    await see(page, 'the widget is on the page with its mark', '.grid .tile .ai-tag');
    const mine = page.locator('.grid .tile', { has: page.locator('.ai-tag') });
    say('the mark is enough, no model is named', !/\bBy\b|Claude/.test(await mine.innerText()));
    if (process.env.SHOT) {
      await page.waitForTimeout(2000);
      await mine.screenshot({ path: process.env.SHOT });
    }
    await mine.locator('.cover').click({ position: { x: 60, y: 14 } });
    await see(page, 'it opens with what was asked', '.maker-lines .said', 'Make a widget of memory');
    say('an unchanged widget cannot be saved', await page.locator('.view-foot button').first().isDisabled());
    await page.locator('.maker-say input').fill('Pink please');
    await page.keyboard.press('Enter');
    await see(page, 'what is not possible is said', '.maker-lines .answer', 'same look');
    await button(page, 'Delete').click();
    await page.locator('.grid .ai-tag').waitFor({ state: 'detached' });
    say('a deleted widget leaves the page', true);
    await page.context().close();
  },
  async off(browser) {
    const page = await open(browser);
    await page.getByRole('button', { name: 'Account and settings' }).click();
    await page.getByRole('menuitemcheckbox', { name: /Assistant/ }).click();
    await page.locator('.ask').waitFor({ state: 'detached' });
    say('no bar when the assistant is off', true);
    await page.keyboard.press('Escape');
    await page.keyboard.press('/');
    await page
      .getByRole('button', { name: /Edit page|Add widget|Arrange/ })
      .first()
      .click();
    const ai = /\bAI\b|(?<!Home )Assistant/;
    const words = await page.locator('body').innerText();
    say('nothing mentions AI', !ai.test(words), words.match(ai));
    await page.context().close();

    const phone = await open(browser, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await phone.evaluate(() => fetch('/api/call/settings.save', { method: 'POST', body: '{"assistant":{"on":true}}' }));
    await ask(phone, 'Fix the memory limit of Immich');
    await see(phone, 'a phone shows the change below the text', '.proposal ins', '3g');
    const label = phone.locator(".ask-tools [class$='_label']").first();
    say('a phone shows only icons in the bar', ((await label.boundingBox())?.width ?? 0) <= 1);
    say(
      'nothing is wider than a phone',
      await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    );
    await phone.context().close();
  },
};

const chosen = process.argv.slice(2);
const browser = await chromium.launch({
  ...(process.env.CHROMIUM && { executablePath: process.env.CHROMIUM }),
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  for (const name of chosen.length ? chosen : Object.keys(parts))
    await parts[name]!(browser).catch((error: Error) => say(name, false, error.message.split('\n').slice(0, 14)));
} finally {
  await browser.close();
}
console.log(failed ? `${failed} failed` : 'All good');
process.exit(failed ? 1 : 0);
