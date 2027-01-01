import type { Page } from '@playwright/test';

export interface Shot {
  name: string;
  from: 'demo' | 'setup' | 'scripted';
  open: string;
  screen: keyof typeof screens;
  steps?: (page: Page) => Promise<unknown>;
}

export const screens = {
  page: { width: 1440, height: 930 },
  desk: { width: 1440, height: 860 },
  phone: { width: 390, height: 844 },
};

const settled = (page: Page) => page.getByText('Checking…').first().waitFor({ state: 'detached', timeout: 60_000 });

export const shots: Shot[] = [
  { name: 'home', from: 'demo', open: '#home', screen: 'page', steps: settled },
  { name: 'app', from: 'demo', open: '#home/app/jellyfin', screen: 'desk' },
  { name: 'logs', from: 'demo', open: '#home/app/jellyfin/logs', screen: 'desk' },
  { name: 'updates', from: 'demo', open: '#home/updates', screen: 'desk' },
  { name: 'alerts', from: 'demo', open: '#home/needs', screen: 'desk' },
  { name: 'access', from: 'demo', open: '#home/access', screen: 'desk' },
  {
    name: 'assistant',
    from: 'scripted',
    open: '#home',
    screen: 'desk',
    async steps(page) {
      const field = page.locator('.ask textarea');
      await field.fill('Fix the memory limit of Immich');
      await field.press('Enter');
      await page.getByText('is enough.').waitFor();
      await page.waitForTimeout(1500);
    },
  },
  { name: 'setup', from: 'setup', open: '', screen: 'desk' },
  { name: 'phone', from: 'demo', open: '#home', screen: 'phone', steps: settled },
];
