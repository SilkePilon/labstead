import { describe, expect, it } from 'vitest';
import type { Machine } from '../src/live/lab';
import { nestsOf, pickMachines } from '../src/widgets/machines/lib';
import { cronText, everyText, fullText } from '../src/widgets/machines/words';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('words for time', () => {
  it('says when something is full', () => {
    const days = [0, 0.4, 1, 13, 42, 200, 430, 1100, 9000];
    expect(days.map((count) => fullText(count * DAY))).toEqual([
      'Full',
      'Full in less than a day',
      'Full in 1 day',
      'Full in 13 days',
      'Full in 6 weeks',
      'Full in 7 months',
      'Full in 1 year',
      'Full in 3 years',
      'Full in more than 10 years',
    ]);
    expect(fullText(undefined)).toBeUndefined();
  });
  it('says how often a job runs', () => {
    const every = [MINUTE, 5 * MINUTE, HOUR, 6 * HOUR, DAY, 2 * DAY, 7 * DAY, 30 * DAY, 90 * MINUTE];
    expect(every.map((ms) => everyText(ms))).toEqual([
      'Every minute',
      'Every 5 minutes',
      'Hourly',
      'Every 6 hours',
      'Daily',
      'Every 2 days',
      'Weekly',
      'Monthly',
      'Every 90 minutes',
    ]);
    expect(everyText(undefined, '0 4 * * 0')).toBe('Weekly on Sunday');
    expect(everyText(undefined)).toBeUndefined();
  });
  it('reads simple cron rules and leaves the others alone', () => {
    const rules = ['*/5 * * * *', '10 * * * *', '0 */6 * * *', '30 3 * * *', '0 4 1 * *', '@daily', '0 9-17 * * 1-5'];
    expect(rules.map(cronText)).toEqual([
      'Every 5 minutes',
      'Hourly',
      'Every 6 hours',
      'Daily',
      'Monthly',
      'Daily',
      '0 9-17 * * 1-5',
    ]);
  });
});

const machine = (id: string, more: Partial<Machine> = {}) =>
  ({ id, name: id, kind: 'machine', state: 'online', type: 'physical', ...more }) as Machine;
describe('machines inside machines', () => {
  const list = [
    machine('vm', { host: 'server' }),
    machine('server'),
    machine('inner', { host: 'vm' }),
    machine('rented', { host: 'unknown' }),
    machine('a', { host: 'b' }),
    machine('b', { host: 'a' }),
  ];
  it('puts guests under the outermost host and survives a loop', () => {
    const nests = nestsOf(list).map(({ machine: { id }, guests }) => [id, guests.map((guest) => guest.id)]);
    expect(nests).toEqual([
      ['a', []],
      ['b', []],
      ['rented', []],
      ['server', ['inner', 'vm']],
    ]);
  });
  it('shows offline machines first when there is no room for all', () => {
    const many = [...Array.from({ length: 9 }, (_, i) => machine(`m${i}`)), machine('z', { state: 'offline' })];
    many.push(machine('guest', { host: 'm1', state: 'offline' }), machine('fine', { host: 'm1' }));
    expect(pickMachines(many, 4).map(({ machine: { id } }) => id)).toEqual(['guest', 'z', 'm0', 'm1']);
  });
});
