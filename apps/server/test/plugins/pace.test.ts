import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { intervalOf, reconnectAfter, retryAfter, unseenInterval } from '../../src/plugins/pace.ts';
import { createSchedule, spread } from '../../src/plugins/schedule.ts';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('schedule', () => {
  it('never runs the same thing twice at the same time', async () => {
    const schedule = createSchedule();
    let now = 0;
    let most = 0;
    let runs = 0;
    const run = async () => {
      runs++;
      most = Math.max(most, ++now);
      schedule.at('a', Date.now(), run);
      await new Promise((resolve) => setTimeout(resolve, 100));
      now--;
    };
    schedule.at('a', Date.now(), run);
    await vi.advanceTimersByTimeAsync(1000);
    expect(most).toBe(1);
    expect(runs).toBeGreaterThan(8);
    schedule.close();
  });

  it('starts no more than a few things at once, oldest first', async () => {
    const schedule = createSchedule({ most: 2 });
    const order: string[] = [];
    let now = 0;
    for (const [index, key] of ['c', 'a', 'b', 'd'].entries())
      schedule.at(key, Date.now() + index, async () => {
        order.push(key);
        expect(++now).toBeLessThanOrEqual(2);
        await new Promise((resolve) => setTimeout(resolve, 50));
        now--;
      });
    await vi.advanceTimersByTimeAsync(300);
    expect(order).toEqual(['c', 'a', 'b', 'd']);
    schedule.close();
  });

  it('spreads collectors over their interval and keeps their rhythm', () => {
    const interval = 15_000;
    const phases = Array.from(
      { length: 200 },
      (_, index) => spread(`connection-${index}/apps`, 1_000_000, interval) % interval,
    );
    const buckets = new Array(5).fill(0);
    for (const phase of phases) buckets[Math.floor(phase / 3000)]++;
    expect(Math.min(...buckets)).toBeGreaterThan(20);
    const first = spread('x', 1_000_000, interval);
    expect(spread('x', first, interval)).toBe(first + interval);
  });
});

describe('pace', () => {
  const S = 1000;
  it('gives the chosen interval to the fastest collectors only', () => {
    expect(intervalOf(15 * S, 15 * S, 60, null)).toBe(60 * S);
    expect(intervalOf(3600 * S, 15 * S, 60, null)).toBe(3600 * S);
    expect(intervalOf(30 * S, 15 * S, 60, null)).toBe(60 * S);
    expect(intervalOf(30 * S, 15 * S, null, 90 * S)).toBe(90 * S);
  });
  it('slows down when nobody looks, most of all what is expensive', () => {
    expect(unseenInterval(5 * S, { wall: 20, busy: 1 })).toBe(30 * S);
    expect(unseenInterval(15 * S, { wall: 3000, busy: 1 })).toBe(120 * S);
    expect(unseenInterval(120 * S, { wall: 20, busy: 90 })).toBe(300 * S);
    expect(unseenInterval(3600 * S, { wall: 3000, busy: 90 })).toBe(3600 * S);
  });
  it('waits longer after every failure, up to 5 minutes', () => {
    expect([1, 2, 3, 20].map((failures) => retryAfter(failures, 15 * S))).toEqual([15 * S, 30 * S, 60 * S, 300 * S]);
    expect(retryAfter(20, 86_400 * S)).toBe(3600 * S);
    expect([1, 2, 30].map(reconnectAfter)).toEqual([5 * S, 10 * S, 300 * S]);
  });
});
