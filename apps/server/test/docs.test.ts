import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { levels } from '../src/access/levels.ts';
import { settingNames } from '../src/config.ts';
import { startTest } from './kit/server.ts';

const docs = join(import.meta.dirname, '../../../docs');
const guide = (name: string) => readFileSync(join(docs, 'guide', name), 'utf8');
const anchor = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s/g, '-');

describe('the guides', () => {
  it('describe every variable', () => {
    const text = guide('configuration.md');
    for (const name of settingNames) expect(text).toContain(`\`LABSTEAD_${name}\``);
  });
  it('describe every setting of the file, with an example that works', async () => {
    const text = guide('configuration.md');
    const server = await startTest();
    const owner = await server.owner();
    await server.core.settings.save({ assistant: { on: true, model: 'one' } });
    const keys = (await owner.call('settings.file', {})).text.matchAll(/^ {0,2}(\w+):/gm);
    for (const [, key] of keys) expect(text).toMatch(new RegExp(`\`${key}\`|^### ${key}$`, 'm'));
    const example = /```yaml\n(name: Home[\s\S]*?)```/.exec(text)![1]!;
    const { faults } = await owner.call('settings.check', { text: example });
    expect(faults.map((fault) => fault.text)).toEqual([
      'Unknown setting “names”',
      'Unknown setting “plugins”',
      '“home” has no automatic layout',
    ]);
    await server.clean();
  });
  it('name every level', () => {
    const text = guide('access.md').toLowerCase();
    for (const name of Object.keys({ ...levels.user })) expect(text).toContain(`| ${name} |`);
  });
  it('link to pages and headings that exist', () => {
    const files = ['guide', 'develop'].flatMap((folder) =>
      readdirSync(join(docs, folder)).map((name) => join(docs, folder, name)),
    );
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const [, link] of text.matchAll(/\]\((?!https?:)([^)\s]+)\)/g)) {
        const [path, heading] = link!.split('#');
        const target = path ? join(dirname(file), path) : file;
        expect([file, link, existsSync(target)]).toEqual([file, link, true]);
        if (!heading) continue;
        const headings = [...readFileSync(target, 'utf8').matchAll(/^#+ (.+)$/gm)].map(([, title]) => anchor(title!));
        expect(headings).toContain(heading);
      }
    }
  });
});
