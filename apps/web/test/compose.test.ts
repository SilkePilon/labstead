import { compose, layoutOf } from '@labstead/protocol/compose';
import { expect, it } from 'vitest';
import { pack } from '../src/board/pack';
import { type Placed, read, type Size } from '../src/state/boards';

const wishes = (first: string, large: string, more: string) => ({
  first: read('a', first),
  large: read('b', large),
  more: read('c', more),
});
const sizes: Record<string, Size[]> = { needs: ['1x1', '2x1', '2x2'], apps: ['2x1', '2x2'], lamp: ['1x1'] };
const sizesOf = ({ kind }: Placed) => sizes[kind] ?? ['1x1', '2x1'];
const cellsIn = (list: Placed[], cols: number) => {
  const { slots, rows } = pack(list, cols);
  return { rows, holes: rows * cols - [...slots.values()].reduce((sum, { w, h }) => sum + w * h, 0) };
};
const rich = wishes(
  'cpu memory internet nas- storage- temperature- power-',
  'apps+ needs+ streams+',
  'updates dns uptime lights jobs tailnet queue app-@a app-@b cleanup public actions restarts logs pods vpn',
);
const poor = wishes('cpu memory storage-', 'needs+', 'apps updates restarts');

it.each([2, 4, 6, 8, 10, 12])('fills %i columns without holes', (cols) => {
  for (const rows of [3, 4]) {
    const shown = cellsIn(compose(rich, cols, rows, sizesOf), cols);
    expect(shown).toEqual({ holes: 0, rows: cols >= 8 ? rows : 24 / cols });
  }
});
it('makes small cards wider to fill the last row', () => {
  const list = compose(
    wishes('cpu memory storage- temperature-', 'needs+ apps+', 'updates jobs logs pods'),
    8,
    3,
    sizesOf,
  );
  expect(cellsIn(list, 8)).toEqual({ holes: 0, rows: 3 });
  expect(list.find(({ kind }) => kind === 'storage')!.size).toBe('2x1');
});
it('shows a large card that does not fit as a medium one', () => {
  const list = compose(wishes('cpu memory', 'needs+ apps+ streams+', 'updates jobs logs pods dns'), 8, 3, sizesOf);
  expect(list.find(({ kind }) => kind === 'streams')!.size).toBe('2x1');
});
it.each([
  ['cpu memory storage- apps', 'updates jobs logs', 6],
  ['cpu memory', 'updates jobs', 4],
  ['cpu memory storage- temperature-', 'updates jobs', 6],
  ['cpu memory storage-', 'needs updates', 4],
])('makes the grid narrower for the small home "%s %s"', (first, more, cols) => {
  const shown = layoutOf(wishes(first, '', more), 8, 3, sizesOf);
  expect({ cols: shown.cols, holes: cellsIn(shown.widgets, shown.cols).holes }).toEqual({ cols, holes: 0 });
});
it('leaves nothing out of a small home', () => {
  expect(compose(poor, 12, 4, sizesOf)).toHaveLength(7);
  expect(compose(wishes('', '', ''), 10, 4, sizesOf)).toEqual([]);
});
