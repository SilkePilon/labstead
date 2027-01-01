import { mkdirSync } from 'node:fs';
import { chromium, type Page } from '@playwright/test';

const [, , out = 'shots', ...steps] = process.argv;
const [width, height] = (process.env.SCREEN ?? '1440x900').split('x').map(Number) as [number, number];
const phone = width < 600;
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  ...(process.env.CHROMIUM && { executablePath: process.env.CHROMIUM }),
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page: Page = await browser.newPage({
  viewport: { width, height },
  deviceScaleFactor: Number(process.env.SCALE ?? 1),
  reducedMotion: process.env.MOTION ? 'no-preference' : 'reduce',
  hasTouch: phone,
  isMobile: phone,
});
page.setDefaultTimeout(Number(process.env.PATIENCE ?? 20_000));
page.on(
  'console',
  (message) =>
    ['error', 'warning'].includes(message.type()) &&
    !/GL Driver|GPU stall/.test(message.text()) &&
    console.log(message.type(), message.text().slice(0, 500)),
);
page.on('pageerror', (error) => console.log('page error', (error.stack ?? error.message).slice(0, 900)));
await page.goto(process.env.ADDRESS ?? 'http://127.0.0.1:7456/');
await page.waitForTimeout(Number(process.env.SETTLE ?? 900));
for (const step of steps) {
  const at = step.indexOf('=');
  const [kind, value] = [step.slice(0, at), step.slice(at + 1)];
  try {
    if (kind === 'click') await page.getByRole('button', { name: value, exact: true }).first().click();
    else if (kind === 'css') await page.locator(value).first().click();
    else if (kind === 'menu') await page.getByRole('menuitem', { name: value, exact: true }).click();
    else if (kind === 'key') await page.keyboard.press(value);
    else if (kind === 'type') await page.keyboard.type(value);
    else if (kind === 'hover') await page.locator(value).first().hover();
    else if (kind === 'wait') await page.waitForTimeout(Number(value));
    else if (kind === 'eval') console.log(JSON.stringify(await page.evaluate(value)));
    else if (kind === 'shot') await page.screenshot({ path: `${out}/${value}.png` });
    else if (kind === 'full') await page.screenshot({ path: `${out}/${value}.png`, fullPage: true });
    else if (kind === 'clip')
      await page
        .locator(value.split('|')[1]!)
        .first()
        .screenshot({ path: `${out}/${value.split('|')[0]}.png` });
    else throw new Error('unknown step');
  } catch (error) {
    console.log('step failed', step, (error as Error).message.split('\n')[0]);
    break;
  }
}
await browser.close();
