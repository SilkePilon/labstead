import type { TaskLine } from '@labstead/protocol';
import { expect, it } from 'vitest';
import { blocksOf, reasonAt, textOf } from '../src/updates/log-parts';

const line = (at: number, more: Partial<TaskLine> = {}): TaskLine => ({
  at,
  time: at * 1000,
  text: `line ${at}`,
  ...more,
});

it('starts a block for every step, and for every hundred lines', () => {
  const lines = [line(1, { part: 'Downloaded' }), line(2), line(3, { part: 'Started' })];
  expect(blocksOf(lines).map(({ part, lines: own }) => [part, own.length])).toEqual([
    ['Downloaded', 2],
    ['Started', 1],
  ]);
  const many = Array.from({ length: 250 }, (_, i) => line(i + 1, i === 0 ? { part: 'Installed' } : {}));
  expect(blocksOf(many).map(({ part, lines: own }) => [part, own.length])).toEqual([
    ['Installed', 100],
    [undefined, 100],
    [undefined, 50],
  ]);
});

it('does not name a step again when the next page repeats it', () => {
  const blocks = blocksOf([line(1, { part: 'Installed' }), line(2, { part: 'Installed' })]);
  expect(blocks).toHaveLength(1);
});

it('says how many lines are left out', () => {
  const blocks = blocksOf([line(1, { part: 'Installed' }), line(900), line(901)]);
  expect(blocks.map(({ left }) => left)).toEqual([0, 898]);
  expect(textOf(blocks)).toBe('== Installed\nline 1\n[898 lines left out]\nline 900\nline 901');
});

it('finds the line with the reason of a failure', () => {
  const why = 'Web does not stay running';
  const lines = [
    line(1, { level: 'error', text: 'ERROR cannot read the configuration' }),
    line(2, { level: 'error', text: why }),
    line(3, { level: 'error', text: 'something in the rollback' }),
    line(4),
  ];
  expect(reasonAt(lines, why)).toBe(2);
  expect(reasonAt(lines, undefined)).toBe(3);
  expect(reasonAt([line(7), line(8)], why)).toBe(8);
  expect(reasonAt([], why)).toBeUndefined();
});
