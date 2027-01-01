import { mkdirSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { findChromium } from '../../scripts/browser/chromium.ts';
import { screens, walkWindows } from './walk.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    at: { type: 'string', default: 'http://127.0.0.1:7456' },
    screen: { type: 'string', multiple: true, default: Object.keys(screens) },
    session: { type: 'string' },
    shots: { type: 'string' },
    shares: { type: 'string', default: '2' },
    most: { type: 'string', default: '3' },
  },
});
if (values.shots) mkdirSync(values.shots, { recursive: true });
const browser = await chromium.launch({
  executablePath: findChromium(),
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const shares = Number(values.shares);
const reports = await Promise.all(
  values.screen.flatMap((screen) =>
    Array.from({ length: shares }, (_, share) =>
      walkWindows(browser, {
        share: [share, shares],
        address: values.at,
        screen,
        session: values.session,
        shots: values.shots,
        most: Number(values.most),
        only: positionals.length ? positionals : undefined,
        say: console.log,
      }),
    ),
  ),
);
await browser.close();
const faults = reports.reduce((sum, report) => sum + report.faults.length, 0);
console.log(`${reports.reduce((sum, { windows }) => sum + windows, 0)} windows and tabs, ${faults} faults`);
process.exitCode = faults ? 1 : 0;
