import { callOf } from '@labstead/protocol/reading';
import type { Setup } from '@labstead/sdk';
import { describe, expect, it } from 'vitest';
import {
  joined,
  type LogFilter,
  lineOf,
  rowsOf as logRows,
  matches,
  spanOf,
  steady,
  valuesIn,
} from '../src/apps/log-line';
import { merged, rowsOf, snap, stepped, tidied } from '../src/apps/settings/spec';
import { fresh } from '../src/apps/use-logs';
import { makeFormat } from '../src/format/format';
import { diffLines } from '../src/lib/diff';
import { readEvent } from '../src/live/stream';
import { pieces } from '../src/ui/highlight';

const MIB = 1024 ** 2;
const format = makeFormat(
  { temperature: 'celsius', clock: 24, currency: '€', energyPrice: 0.25, timeZone: 'UTC' },
  () => 0,
);

describe('log lines', () => {
  it.each([
    ['192.0.2.1 - - "GET /api/items HTTP/1.1" 200 1834 12ms', { verb: 'GET', path: '/api/items', code: 200, ms: 12 }],
    ['[GIN] 2027/01/01 - 05:00:00 | 200 | POST /login 302 1.2s', { verb: 'POST', path: '/login', code: 302, ms: 1200 }],
    ['DELETE /items/4 404', { verb: 'DELETE', path: '/items/4', code: 404 }],
  ])('reads the request in %s', (text, call) => expect(callOf(text)).toEqual(call));
  it('leaves other lines alone', () => {
    expect(callOf('GET ready for 200 guests')).toBeUndefined();
  });
  const lines = (...texts: (string | [text: string, from: string, time?: number])[]) =>
    texts.map((given, key) => {
      const [text, from, time = key * 100] = typeof given === 'string' ? [given] : given;
      const level = /ERR/.test(text) ? ('error' as const) : ('info' as const);
      return lineOf({ time, level, text, ...(from && { from }) }, key);
    });
  const rows = (given: ReturnType<typeof lines>, find = '', filter: LogFilter = {}) =>
    logRows(joined(given), find, filter);
  it('puts a stack trace below its line, for each part on its own', () => {
    const [first, second, ...rest] = joined(
      lines(['ERR it broke', 'a'], ['ready', 'b'], ['  at run (a.js:1)', 'a'], ['  at main (a.js:9)', 'a']),
    );
    expect(rest).toHaveLength(0);
    expect(first).toMatchObject({ one: { message: 'it broke', rest: '  at run (a.js:1)\n  at main (a.js:9)' } });
    expect(second!.one.message).toBe('ready');
    expect(joined(lines(['ERR it broke', 'a', 0], ['  at run (a.js:1)', 'a', 60_000]))).toHaveLength(2);
  });
  it('counts lines that only differ in numbers, also when they take turns', () => {
    const [a, b, c] = ['saved 1 key', 'GET /health 200 1ms', 'ERR saved 1 key'];
    const all = rows(lines(a!, b!, 'saved 22 keys', 'saved 3 key', b!, c!));
    expect(all.map(({ one, all }) => [one.message || one.call?.path, all.length])).toEqual([
      ['saved 1 key', 2],
      ['/health', 2],
      ['saved 22 keys', 1],
      ['saved 1 key', 1],
    ]);
    expect(rows(lines(a!, a!), '', { loose: true })).toHaveLength(2);
    expect(rows(lines(a!, a!), 'saved')).toHaveLength(2);
    expect(rows(lines([a!, '', 0], [a!, '', 80 * 60_000]))).toHaveLength(2);
  });
  it('lists every value of the counted lines', () => {
    const [row] = rows(lines('msg="sent" to=anna size=1', 'msg="sent" to=ben size=1'));
    expect(valuesIn(row!)).toEqual([
      ['to', ['anna', 'ben']],
      ['size', ['1']],
    ]);
  });
  it('draws only the time that was loaded, in even steps', () => {
    const now = Date.UTC(2027, 0, 1, 12);
    const few = [lineOf({ time: now - 5 * 60_000, level: 'info', text: 'a' }, 0)];
    expect(spanOf(few, now, 60, 1000)).toEqual({ step: 60_000, from: now + 60_000 - 3_600_000 });
    const { step, from } = spanOf(few, now, 60, 1);
    expect([step, from <= now - 5 * 60_000]).toEqual([10_000, true]);
  });
  it('can show only similar lines, or hide them', () => {
    const given = lines('saved 1 key', 'loaded', 'saved 2 key');
    const { kin } = given[0]!;
    expect(rows(given, '', { like: kin })).toHaveLength(2);
    expect(rows(given, '', { without: [kin] }).map(({ one }) => one.message)).toEqual(['loaded']);
  });
  it('keeps the rows that did not change, so they are not drawn again', () => {
    const given = lines('saved 1 key', 'loaded', 'saved 2 key');
    const before = rows(given.slice(0, 2));
    const after = steady(new Map(before.map((row) => [row.key, row])), rows(given));
    expect(after[0]).not.toBe(before[0]);
    expect(after[1]).toBe(before[1]);
  });
  it('searches text and part', () => {
    expect(matches({ time: 1, level: 'info', text: 'Cache refreshed', from: 'redis' }, 'REDIS')).toBe(true);
    expect(matches({ time: 1, level: 'info', text: 'Cache refreshed' }, 'redis')).toBe(false);
  });
  it('drops lines that were already shown after connecting again', () => {
    const row = (time: number, text: string) => ({ time, text, level: 'info' as const });
    expect(fresh([row(1, 'a'), row(2, 'b')], [row(2, 'b'), row(2, 'c'), row(3, 'd')])).toEqual([
      row(2, 'c'),
      row(3, 'd'),
    ]);
  });
  it('reads server-sent events', () => {
    expect(readEvent('event: trouble\ndata: {"message":"x"}')).toEqual({ name: 'trouble', data: { message: 'x' } });
    expect(readEvent(': beat')).toBeNull();
  });
});

describe('app settings', () => {
  const base: Setup = {
    memory: 512 * MIB,
    cpu: null,
    replicas: 1,
    storage: [{ id: 'a', name: 'data', path: '/data', size: 10e9, grows: true }],
    variables: [
      { name: 'TZ', value: 'UTC' },
      { name: 'KEY', secret: '.env file' },
    ],
  };
  const rows = (draft: Parameters<typeof merged>[1]) => rowsOf(base, merged(base, draft), format, (id) => id);
  it('steps memory in sizes people use', () => {
    expect(snap(700 * MIB, 8192 * MIB)).toBe(704 * MIB);
    expect(stepped(1024 * MIB, 1, 8192 * MIB)).toBe(1280 * MIB);
    expect(stepped(64 * MIB, -3, 8192 * MIB)).toBe(64 * MIB);
  });
  it('forgets a value that is back to what it was', () => {
    expect(tidied(base, { memory: 512 * MIB, cpu: 2 })).toEqual({ cpu: 2 });
    expect(tidied(base, { storage: [{ id: 'a', size: 10e9 }] })).toEqual({});
  });
  it('names every change and can undo one', () => {
    const draft = {
      memory: null,
      variables: [
        { name: 'TZ', value: 'Europe/Berlin' },
        { name: 'NEW', value: '1' },
      ],
    };
    const list = rows(draft);
    expect(list.map(({ name, from, to }) => [name, from, to])).toEqual([
      ['Memory', '512 MiB', 'No limit'],
      ['TZ', undefined, 'Edited'],
      ['NEW', undefined, 'Added'],
      ['KEY', undefined, 'Removed'],
    ]);
    expect(rows(list[3]!.undo(draft)).map(({ name }) => name)).toEqual(['Memory', 'TZ', 'NEW']);
    expect(rows(list[0]!.undo(draft)).map(({ name }) => name)).toEqual(['TZ', 'NEW', 'KEY']);
  });
});

describe('files', () => {
  it('shows changed lines, with lines around them when asked', () => {
    expect(diffLines('a\nb\nc\nd\n', 'a\nx\nc\nd\n')).toEqual(['- b', '+ x']);
    expect(diffLines('a\nb\nc\nd\n', 'a\nx\nc\nd\n', 1)).toEqual(['  a', '- b', '+ x', '  c']);
    expect(diffLines('', 'a\nb\n')).toEqual(['+ a', '+ b']);
    expect(diffLines('a\nb\nc\nd\ne\n', 'x\nb\nc\nd\ny\n', 1)).toEqual(['- a', '+ x', '  b', '  d', '- e', '+ y']);
  });
  it('colors without losing a character', () => {
    for (const line of [
      '  image: "a:b" # note',
      '- ./data:/data',
      'KEY=value # x',
      '   ',
      'a: |',
      '# note',
      'ports: [80, 443]',
      "  'x y': yes",
    ])
      for (const language of ['yaml', 'env', 'json', 'plain'] as const)
        expect(
          pieces(line, language)
            .map(([text]) => text)
            .join(''),
        ).toBe(line);
    expect(pieces('  memory: 512m', 'yaml').find(([text]) => text === 'memory')?.[1]).toBe('key');
  });
});
