import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { commands } from '../src/commands.ts';

it('has the same commands in the README', async () => {
  const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');
  for (const { label, text } of commands) expect(readme.includes(text), label).toBe(true);
});
