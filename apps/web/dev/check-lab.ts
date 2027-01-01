import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { chromium, type Locator, type Page } from '@playwright/test';

const part = process.argv[2] ?? 'machines';
const port = Number(process.env.PORT) || 7581 + Math.max(0, ['machines', 'large', 'storage'].indexOf(part));
const servers: ChildProcess[] = [];
async function serve(home: string, on: number) {
  const file = fileURLToPath(new URL('./server.ts', import.meta.url));
  const server = spawn(process.execPath, [file, '--home', home, '--port', String(on)], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  servers.push(server);
  await once(server.stdout!, 'data');
}
let failed = 0;
const say = (name: string, ok: boolean, more: unknown = '') => {
  if (!ok) failed++;
  console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(more));
};
const until = async (test: () => Promise<boolean>, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((done) => setTimeout(done, 80)))
    if (await test().catch(() => false)) return true;
  return false;
};
const text = async (at: Locator) => (await at.textContent()) ?? '';
const browser = await chromium.launch({
  ...(process.env.CHROMIUM && { executablePath: process.env.CHROMIUM }),
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
async function open(view: string, work: (page: Page, rowOf: (name: string) => Locator) => Promise<void>) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on('pageerror', (error) => say(`page error: ${error.message}`, false));
  try {
    await page.goto(`http://127.0.0.1:${port}/#home/${view}`);
    await page.locator('.sheet').waitFor();
    await work(page, (name) => page.locator('.sheet .task', { hasText: name }));
  } catch (error) {
    say(`${view} stopped`, false, (error as Error).message.split('\n').slice(0, 3));
  }
  await context.close();
}
const sure = async (button: Locator) => {
  await button.click();
  await button.click();
};

const parts: Record<string, () => Promise<void>> = {
  async machines() {
    await serve('docker', port);
    await open('machine/mini', async (page) => {
      const mute = page.getByRole('switch', { name: 'Mute alerts' });
      await mute.click();
      say('muting stays on', await until(async () => (await mute.getAttribute('data-state')) === 'checked'));
      await mute.click();
      say('and can be undone', await until(async () => (await mute.getAttribute('data-state')) === 'unchecked'));
      const foot = page.locator('.view-foot');
      await foot
        .getByRole('button', { name: /Reboot/ })
        .first()
        .click();
      say('a reboot asks first', await until(async () => (await text(foot)).includes('Reboot Mini PC?')));
      say('and says what goes offline', (await text(foot)).includes('Takes 17 apps offline'), await text(foot));
    });
    await open('jobs', async (page, rowOf) => {
      const job = rowOf('Health check');
      await job.getByRole('switch').click();
      say('a job can be disabled', await until(async () => (await text(job)).includes('Disabled')));
      await rowOf('Scan media').getByRole('button', { name: 'Retry' }).click();
      say(
        'a retry clears the failure',
        await until(async () => (await text(page.locator('.view-title'))).includes('No failures')),
      );
    });
  },
  async large() {
    await serve('big', port);
    await open('machines', async (page) => {
      await page.getByLabel('Search machines').first().fill('vm-1');
      const guests = page.locator('.machines .guest');
      say('guests stay under their host', await until(async () => (await guests.count()) > 3));
      say('the host stays visible', /^hazel 7/.test(await text(page.locator('.machines button').first())));
    });
    await open('failover', async (page) => {
      await page.getByRole('button', { name: 'Simulate failure of Castor', exact: true }).click();
      say('a failure names the apps', await until(async () => (await page.locator('.fate li').count()) > 2));
    });
  },
  async storage() {
    await serve('docker', port);
    await open('volumes', async (page, rowOf) => {
      await sure(rowOf('Photos').locator('.act'));
      say('a volume can grow', await until(async () => (await text(rowOf('Photos'))).includes('of 750 GB')));
      await rowOf('Media').locator('.task-hit').click();
      const line = page.locator('.figure-line');
      say('a row picks its forecast', await until(async () => (await text(line)).includes('Media')));
    });
    await open('cleanup', async (page, rowOf) => {
      const row = rowOf('Old logs');
      await row.locator('.task-hit').click();
      const paths = page.locator('.waste-paths code');
      say('the exact files are shown', await until(async () => (await paths.count()) === 9));
      await sure(row.locator('.act'));
      say('deleting removes the row', await until(async () => (await row.count()) === 0));
      const foot = page.locator('.view-foot');
      say('the total follows', await until(async () => (await text(foot)).includes('306 GB')), await text(foot));
    });
    await open('space', async (page) => {
      const title = page.locator('.view-title');
      await page.getByRole('button', { name: 'Scan now' }).click();
      say('a scan shows that it runs', await until(async () => (await text(title)).includes('Scanning…')));
      say('and when it was', await until(async () => (await text(title)).includes('just now')), await text(title));
      await page.getByRole('button', { name: 'Open Series' }).click();
      const line = page.locator('.figure-line');
      say('a folder opens', await until(async () => (await text(line)).includes('212 series')));
      const hash = await page.evaluate(() => location.hash);
      say('the address keeps the folder', hash.includes('space/series'), hash);
    });
  },
};
await parts[part]!();
await browser.close();
for (const server of servers) server.kill();
console.log(failed ? `${part}: ${failed} failed` : `${part}: all good`);
process.exitCode = failed ? 1 : 0;
