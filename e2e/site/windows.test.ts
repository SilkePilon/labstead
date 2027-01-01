import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type Browser, chromium } from '@playwright/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findChromium } from '../../scripts/browser/chromium.ts';
import { screens, walkWindows } from './walk.ts';

const main = resolve(import.meta.dirname, '../../dist/main.js');
const freePort = () =>
  new Promise<number>((done) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => done(port));
    });
  });

describe.each([
  ['a home with Docker', '1'],
  ['a home with Kubernetes', 'cluster'],
])('windows of %s', (_, demo) => {
  let browser: Browser;
  let server: ChildProcess;
  let address = '';
  const folder = mkdtempSync(join(tmpdir(), 'labstead-windows-'));

  beforeAll(async () => {
    if (!existsSync(main)) throw new Error('The site is not built. Run "pnpm build" first');
    const port = await freePort();
    address = `http://127.0.0.1:${port}`;
    server = spawn(process.execPath, [main], {
      env: {
        PATH: process.env.PATH,
        HOME: folder,
        KUBECONFIG: '/nonexistent',
        DOCKER_HOST: 'unix:///nonexistent',
        LABSTEAD_DEMO: demo,
        LABSTEAD_HOST: '127.0.0.1',
        LABSTEAD_PORT: String(port),
        LABSTEAD_DATA: folder,
      },
      stdio: 'ignore',
    });
    await expect
      .poll(
        () =>
          fetch(address).then(
            ({ ok }) => ok,
            () => false,
          ),
        { timeout: 30_000 },
      )
      .toBe(true);
    browser = await chromium.launch({
      executablePath: findChromium(),
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });
  });
  afterAll(async () => {
    await browser?.close();
    server?.kill();
    rmSync(folder, { recursive: true, force: true });
  });

  it.each(Object.keys(screens))('fit on the screen "%s", in every tab', async (screen) => {
    const shares = 3;
    const reports = await Promise.all(
      Array.from({ length: shares }, (_one, at) =>
        walkWindows(browser, { address, screen, most: 2, share: [at, shares] }),
      ),
    );
    expect(reports.flatMap(({ faults }) => faults)).toEqual([]);
    expect(reports.reduce((sum, { windows }) => sum + windows, 0)).toBeGreaterThan(100);
  });
});
