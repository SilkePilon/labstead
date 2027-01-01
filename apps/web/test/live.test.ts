import type { Board } from '@labstead/protocol';
import { beforeEach, describe, expect, it } from 'vitest';
import { Trace } from '../src/dither/feed';
import { bucket, spread } from '../src/live/series';
import { forgetAll, hold, isReady, listOf, receive, release } from '../src/live/topics';

describe('history', () => {
  it('fills the grid and leaves gaps open', () => {
    const points = [0, 10, 20, 60, 70].map((time) => [time, time] as [number, number]);
    expect(spread(points, 10, 0, 70, 8)).toEqual([0, 10, 20, null, null, null, 60, 70]);
  });
  it('averages whole days without mixing neighbours', () => {
    expect(
      bucket(
        [
          [5, 100],
          [15, 80],
          [18, 100],
          [35, null],
        ],
        0,
        40,
        4,
      ),
    ).toEqual([100, 90, null, null]);
  });
});

describe('live graph', () => {
  const make = () => {
    let now = 0;
    const trace = new Trace(() => now);
    return { trace, go: (time: number) => void (now = time) };
  };
  it('keeps a value flat until a new one arrives', () => {
    const { trace } = make();
    trace.push(1000, 10);
    trace.push(61_000, 20);
    expect(trace.at(30)).toBe(10);
    expect(trace.at(61)).toBe(20);
  });
  it('shows a gap while the connection was lost', () => {
    const { trace } = make();
    trace.push(1000, 10);
    trace.cut(10_000);
    trace.push(60_000, 20);
    expect(trace.at(30)).toBeNaN();
    expect(trace.at(60)).toBe(20);
  });
  it('changes its scale slowly', () => {
    const { trace } = make();
    trace.push(1000, 10);
    const before = trace.top(0, 5);
    trace.push(20_000, 100);
    const after = trace.top(0, 25);
    expect(after).toBeGreaterThan(before);
    expect(after).toBeLessThan(100);
  });
});

describe('topics', () => {
  const board = (id: string, name = id): Board => ({ id, name, widgets: [] });
  const ids = () => listOf('boards').map(({ id, name }) => `${id} ${name}`);
  beforeEach(forgetAll);
  it('takes a whole list, changes and removals', () => {
    expect(isReady('boards')).toBe(false);
    receive({ topic: 'boards', reset: true, set: [board('a'), board('b')] });
    receive({ topic: 'boards', set: [board('b', 'new')], gone: ['a'] });
    expect(ids()).toEqual(['b new']);
    receive({ topic: 'boards', reset: true, set: [] });
    expect(ids()).toEqual([]);
    expect(isReady('boards')).toBe(true);
  });
  it('does not overwrite a page that is being edited here', () => {
    receive({ topic: 'boards', reset: true, set: [board('a', 'mine')] });
    hold('boards', 'a');
    receive({ topic: 'boards', set: [board('a', 'other')] });
    receive({ topic: 'boards', reset: true, set: [board('a', 'other'), board('b')] });
    expect(ids()).toContain('a mine');
    release('boards', 'a');
    receive({ topic: 'boards', set: [board('a', 'other')] });
    expect(ids()).toContain('a other');
  });
});
