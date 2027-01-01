import { readFile } from 'node:fs/promises';
import { icons } from '@labstead/sdk/icons';
import { expect, test } from 'vitest';

test('the site can draw every icon a plugin may use', async () => {
  const source = await readFile(new URL('../../../apps/web/src/ui/icon.tsx', import.meta.url), 'utf8');
  const drawn = new Set([...source.matchAll(/^\s+'?(\w+)'?: \w+Icon,$/gm)].map(([, name]) => name));
  expect(icons.filter((name) => !drawn.has(name))).toEqual([]);
});
