import { expect, it } from 'vitest';
import { DAY } from '../src/format';
import { spanOfDays, windowOf } from '../src/widgets/general/services';

it('shows the time that the checks are old', () => {
  const now = 400 * DAY;
  const name = (...days: (number | undefined)[]) =>
    windowOf(
      days.map((age) => ({ createdAt: age === undefined ? undefined : now - age * DAY })),
      now,
    ).name;
  expect(name(0.01)).toBe('Last hour');
  expect(name(0.01, 1)).toBe('Last 24 hours');
  expect(name(5)).toBe('Last 7 days');
  expect(name(200)).toBe('Last 90 days');
  expect(name(undefined)).toBe('Last 90 days');
  expect(name()).toBe('Last 90 days');
});
it('draws no healthy days where nothing was measured', () => {
  expect(spanOfDays([null, null])).toEqual({ from: 1, marks: [] });
  expect(spanOfDays([null, 100, 90])).toEqual({ from: 1 / 3, marks: [{ at: 2.5 / 3, bad: true }] });
});
