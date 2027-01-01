import type { UpdateFile } from '@labstead/protocol';
import { expect, it } from 'vitest';
import { createAssistant } from '../../src/assistant/index.ts';
import { replaceOnce } from '../../src/assistant/tools/text.ts';
import { createHome } from './home.ts';
import { type Move, scripted } from './script.ts';

const before = `services:
  immich:
    image: example/immich:1.9
    environment:
      OLD_NAME: "yes"
      DB_PASSWORD: correct-horse
`;
const file: UpdateFile = {
  path: 'apps/immich/compose.yaml',
  before,
  after: before.replace('1.9', '2.0'),
  repo: 'https://git.example.com/alex/homelab.git',
  branch: 'main',
};
const fix = (moves: (Move | ((prompt: string) => Move))[], files = [file]) => {
  const home = createHome();
  const model = scripted(moves);
  const steps: string[] = [];
  const work = createAssistant(home, model.open).mend({
    prompt: 'Update Immich from 1.9 to 2.0.\n- OLD_NAME: renamed to NEW_NAME',
    files,
    app: 'immich',
    who: home.user('alex', 'admin'),
    step: (text) => void steps.push(text),
  });
  return { home, model, steps, work };
};
const edit = (find: string, replace: string, path = file.path) => ({
  calls: [{ name: 'edit_file', input: { path, find, replace } }],
});
const check = { calls: [{ name: 'check_files', input: {} }] };

it('changes the files, checks them and applies nothing', async () => {
  const { home, model, steps, work } = fix([
    edit('OLD_NAME', 'NEW_NAME'),
    check,
    { text: 'The setting OLD_NAME is now NEW_NAME.\n\nThe start was not tested.' },
  ]);
  const { files, note } = await work;
  expect(files).toEqual([{ ...file, after: file.after.replace('OLD_NAME', 'NEW_NAME') }]);
  expect(note).toContain('not tested');
  expect(steps).toEqual(expect.arrayContaining(['Changing compose.yaml…', 'Checking the files…']));
  expect(home.changed).toEqual([]);
  expect(home.acted).toEqual([]);
  expect(JSON.stringify(model.prompts)).not.toContain('correct-horse');
});
it('touches no other files and keeps secrets in their place', async () => {
  const { model, work } = fix([
    edit('a', 'b', 'apps/other/compose.yaml'),
    edit('DB_PASSWORD: ••••••••', 'DB_PASSWORD: open'),
    edit('image', 'picture'.repeat(2)),
    edit('e', 'x'),
    { text: 'Nothing was changed.' },
  ]);
  await expect(work).resolves.toMatchObject({ files: [{ after: expect.stringContaining('correct-horse') }] });
  const last = JSON.stringify(model.prompts.at(-1));
  expect(last).toContain('Only these files can change');
  expect(last).toContain('Hidden values have to stay');
  expect(last).toContain('it has to occur once');
});
it('does not hand over a fix that fails the check', async () => {
  const { home, work } = fix([edit('OLD_NAME', 'NEW_NAME'), { text: 'Done.' }]);
  home.faults.push({ path: file.path, line: 5, text: 'Unknown setting NEW_NAME' });
  await expect(work).rejects.toThrow('line 5: Unknown setting');
});
it('says why when nothing can be fixed', async () => {
  const why = 'The database has to be converted first.';
  const { work } = fix([{ calls: [{ name: 'no_fix', input: { why } }] }, { text: why }]);
  await expect(work).rejects.toThrow('Nothing was changed. The database has to be converted first.');
  await expect(fix([{ text: 'The version was changed.' }]).work).rejects.toThrow(/^No fix was found$/);
});
it('finds text without its indentation, and only once', () => {
  const text = 'a:\n    b: 1\n    c: 2\nd:\n  b: 1\n';
  expect(replaceOnce(text, 'b: 1\nc: 2', 'e:\n  f: 3')).toEqual({ text: 'a:\n    e:\n      f: 3\nd:\n  b: 1\n' });
  expect(replaceOnce(text, 'c: 2', 'c: 3')).toEqual({ text: text.replace('c: 2', 'c: 3') });
  expect(replaceOnce(text, 'b: 1', 'x')).toEqual({ count: 2 });
  expect(replaceOnce(text, 'z', 'x')).toEqual({ count: 0 });
});
