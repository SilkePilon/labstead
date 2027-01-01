import { expect, test } from 'vitest';
import { spanOf } from '../api.ts';
import { splitEntries } from '../entries.ts';

async function* inPieces(text: string, size: number) {
  const bytes = new TextEncoder().encode(text);
  for (let at = 0; at < bytes.length; at += size) yield bytes.subarray(at, at + size);
}
const read = async (text: string, size: number) => {
  const list = [];
  for await (const row of splitEntries(inPieces(text, size))) list.push(row);
  return list;
};

const list = [
  { title: 'A "quoted" name \\', inner: { list: [{ a: 1 }, { b: '}]' }] } },
  { title: 'Amélie, 雪', empty: {}, none: [] },
  { title: '[{"', number: -1.5 },
];

test.each([1, 2, 3, 7, 64, 5000])('reads a list in pieces of %i bytes', async (size) => {
  expect(await read(JSON.stringify(list), size)).toEqual(list);
  expect(await read(`  ${JSON.stringify(list, null, 2)}\n`, size)).toEqual(list);
  expect(await read('[]', size)).toEqual([]);
});

test('refuses answers that are not a complete list', async () => {
  await expect(read('<html></html>', 4)).rejects.toMatchObject({ code: 'answer' });
  await expect(read('[{"title":"Half', 4)).rejects.toMatchObject({ code: 'answer' });
  await expect(read('', 4)).rejects.toMatchObject({ code: 'answer' });
});

test('reads the time that is left', () => {
  expect(spanOf('00:01:30')).toBe(90_000);
  expect(spanOf('2.01:00:00')).toBe(49 * 3_600_000);
  expect(spanOf(null)).toBeUndefined();
});
