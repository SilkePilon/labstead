import { describe, expect, it } from 'vitest';
import { DAY, HOUR, MINUTE, makeFormat, type Units } from '../src/format/format';

const units: Units = {
  temperature: 'celsius',
  clock: 24,
  currency: '€',
  energyPrice: 0.25,
  timeZone: 'Europe/Amsterdam',
};
const now = Date.parse('2026-12-30T21:40:00+01:00');
const of = (more: Partial<Units> = {}) => makeFormat({ ...units, ...more }, () => now);
const format = of();

describe('numbers', () => {
  it('shows memory in binary and other sizes in decimal units', () => {
    expect(format.memory(32 * 1024 ** 3)).toBe('32 GiB');
    expect(format.bytes(1_500_000_000)).toBe('1.5 GB');
  });
  it('shortens large counts and groups smaller ones', () => {
    expect(format.count(1284)).toBe('1,284');
    expect(format.count(41_200)).toBe('41.2k');
    expect(format.count(0)).toBe('0');
  });
  it('shows network speed in bits', () => {
    expect(format.speed(4_750_000)).toBe('38 Mb/s');
  });
  it('follows the units in the settings', () => {
    expect(format.temperature(51)).toBe('51°C');
    expect(of({ temperature: 'fahrenheit' }).temperature(51)).toBe('124°F');
    expect(of({ temperature: 'fahrenheit' }).degrees(51)).toBe(124);
    expect(format.cost(10)).toBe('€2.50');
    expect(of({ currency: 'kr' }).cost(10)).toBe('2.50 kr');
  });
});

describe('times', () => {
  it('says how long ago something was', () => {
    expect(format.ago(now - 20_000)).toBe('Just now');
    expect(format.ago(now - MINUTE)).toBe('1 minute ago');
    expect(format.ago(now - 3 * DAY)).toBe('3 days ago');
    expect(format.age(now - 4 * HOUR)).toBe('4h');
  });
  it('says when something is due', () => {
    expect(format.due(now + 20 * MINUTE)).toBe('In 20 minutes');
    expect(format.due(now + 5 * HOUR)).toBe('Tonight');
    expect(format.due(now + 14 * HOUR)).toBe('Tomorrow');
    expect(format.due(now + 4 * DAY)).toBe('Sunday');
  });
  it('uses the time zone and clock of the settings', () => {
    expect(format.clock(now)).toBe('21:40');
    expect(of({ clock: 12 }).clock(now)).toMatch(/^9:40\sPM$/);
    expect(of({ timeZone: 'America/New_York' }).clock(now)).toBe('15:40');
    expect(() => of({ timeZone: 'Nowhere/City' }).clock(now)).not.toThrow();
  });
  it('names the day', () => {
    expect(format.day(now)).toBe('Today');
    expect(format.day(now - DAY)).toBe('Yesterday');
    expect(format.at(now - DAY + HOUR, DAY)).toBe('22:40, yesterday');
  });
});

describe('fields', () => {
  it('reads the description of a field', () => {
    expect(format.text('down', { type: 'state', states: { down: { label: 'Down', tone: 'bad' } } })).toBe('Down');
    expect(format.text(true, { type: 'flag' })).toBe('Yes');
    expect(format.text(['a', 'b'], { type: 'texts' })).toBe('a, b');
    expect(format.text(0.237, { type: 'number', unit: 'cores' })).toBe('23.7% of a core');
    expect(format.text(undefined, { type: 'count' })).toBe('–');
  });
});
