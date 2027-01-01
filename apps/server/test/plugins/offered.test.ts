import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { openSite, type Site } from './site.ts';

let site: Site;
beforeAll(async () => {
  site = await openSite({ folder: join(import.meta.dirname, 'offered'), live: true });
});
afterAll(() => site.stop());
const hidden = () => site.core.plugins.catalog().flatMap(({ id, hidden }) => (hidden ? [id] : []));

it('offers every plugin except the source of the demo, also one without an address', () => {
  expect(site.core.plugins.catalog().map(({ id }) => id)).toEqual(['demo', 'tunnel']);
  expect(hidden()).toEqual(['demo']);
});
it('shows the source of the demo inside the demo', () => {
  Object.assign(site.core.config, { demo: 'home' });
  expect(hidden()).toEqual([]);
});
