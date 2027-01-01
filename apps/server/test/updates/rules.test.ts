import { describe, expect, test } from 'vitest';
import type { Assessment, Pending } from '../../src/updates/checks/index.ts';
import { DAY, HOUR } from '../../src/updates/clock.ts';
import { decide, type Given } from '../../src/updates/rules/decide.ts';
import { grouped, inOrder } from '../../src/updates/rules/order.ts';
import { preview } from '../../src/updates/rules/preview.ts';
import { inWindow, nextAt, nextSlot } from '../../src/updates/rules/time.ts';
import { firstRules as shipped } from '../../src/updates/store.ts';
import { inRange } from '../../src/updates/versions/range.ts';
import { wantedImage } from './tools.ts';

const firstRules = { ...shipped, small: 'auto' as const };
const zone = 'Europe/Amsterdam';
const at = (text: string) => Date.parse(text);
const now = at('2027-01-01T20:40:00Z');
const pending = (more: Partial<Pending> = {}): Pending => ({
  id: 'jellyfin',
  tracked: 'jellyfin',
  target: { kind: 'app', id: 'jellyfin', name: 'Jellyfin' },
  type: 'app',
  size: 'patch',
  lane: 'small',
  installed: '1.0.0',
  available: '1.0.1',
  releasedAt: now - 2 * DAY,
  seenAt: now - DAY,
  notes: null,
  ...more,
});
const fine: Assessment = { grade: 'ok', needs: ['restart'], verdict: '', checks: [], undo: true };
const given = (more: Partial<Given> = {}): Given => ({ rules: firstRules, zone, now, ...more });

describe('install times', () => {
  test('the next full hour without a window', () => expect(nextSlot(now, null, zone)).toBe(at('2027-01-01T21:00:00Z')));
  test('the window of the time zone', () =>
    expect(nextSlot(now, { from: '03:00', to: '05:00' }, zone)).toBe(at('2027-01-02T02:00:00Z')));
  test('at once inside the window', () =>
    expect(nextSlot(at('2027-01-02T02:30:00Z'), { from: '03:00', to: '05:00' }, zone)).toBe(
      at('2027-01-02T02:30:00Z'),
    ));
  test('a window over midnight', () => {
    expect(inWindow(at('2027-01-01T23:30:00Z'), { from: '23:00', to: '02:00' }, zone)).toBe(true);
    expect(inWindow(at('2027-01-01T12:00:00Z'), { from: '23:00', to: '02:00' }, zone)).toBe(false);
  });
  test('the night the clock goes forward', () =>
    expect(nextAt(at('2027-03-27T22:00:00Z'), '04:00', zone)).toBe(at('2027-03-28T02:00:00Z')));
  test('the night the clock goes back', () =>
    expect(nextAt(at('2027-10-30T21:00:00Z'), '04:00', zone)).toBe(at('2027-10-31T03:00:00Z')));
});

describe('decisions', () => {
  test('nothing is automatic until somebody chooses it', () =>
    expect(decide(pending(), fine, given({ rules: shipped })).state).toBe('ready'));
  const rows: [string, Partial<Pending>, Partial<Assessment>, Partial<Given>, string, number | null][] = [
    ['automatic small release', {}, {}, {}, 'scheduled', at('2027-01-01T21:00:00Z')],
    ['major release waits for a person', { size: 'major' }, {}, {}, 'ready', null],
    [
      'major release when the rule allows it',
      { size: 'major' },
      {},
      { rules: { ...firstRules, major: 'auto' } },
      'scheduled',
      at('2027-01-01T21:00:00Z'),
    ],
    ['a finding needs a review', {}, { grade: 'look' }, {}, 'review', null],
    ['a blocking finding blocks', {}, { grade: 'stop' }, {}, 'blocked', null],
    ['minimum age', {}, {}, { rules: { ...firstRules, age: 3 } }, 'scheduled', at('2027-01-02T21:00:00Z')],
    [
      'security skips the minimum age',
      {},
      { needs: ['security'] },
      { rules: { ...firstRules, age: 7 } },
      'scheduled',
      at('2027-01-01T21:00:00Z'),
    ],
    ['manual for one app', {}, {}, { policy: { how: 'manual' } }, 'ready', null],
    [
      'automatic for one app',
      { size: 'major' },
      {},
      { policy: { how: 'auto' } },
      'scheduled',
      at('2027-01-01T21:00:00Z'),
    ],
    ['skipped version', {}, {}, { skipped: '1.0.1' }, 'skipped', null],
    ['a newer version is not skipped', {}, {}, { skipped: '1.0.0' }, 'scheduled', at('2027-01-01T21:00:00Z')],
    [
      'planned by a person',
      {},
      { grade: 'look' },
      { plan: { id: 'jellyfin', version: '1.0.1', way: 'time', time: now + HOUR, by: 'alex' } },
      'scheduled',
      now + HOUR,
    ],
    [
      'a plan for an older version is void',
      {},
      { grade: 'look' },
      { plan: { id: 'jellyfin', version: '1.0.0', way: 'time', time: now, by: 'alex' } },
      'review',
      null,
    ],
    ['another updater is active', {}, {}, { held: true }, 'ready', null],
  ];
  test.each(rows)('%s', (_, one, assessment, more, state, plannedAt) =>
    expect(decide(pending(one), { ...fine, ...assessment }, given(more))).toMatchObject({ state, plannedAt }),
  );
  test('active streams wait for idle', () =>
    expect(decide(pending(), { ...fine, needs: ['sessions'] }, given()).planned).toBe('idle'));
});

describe('order and groups', () => {
  const app = (id: string, image: string, more: Partial<Pending> = {}) =>
    pending({ id, tracked: id, target: { kind: 'app', id, name: id }, wanted: wantedImage(image), ...more });
  test('database first, this site last', () => {
    const list = [
      app('site', 'ghcr.io/acme/site:1.0.0', { target: { kind: 'site', id: 'site', name: 'Site' } }),
      app('nextcloud', 'nextcloud:33'),
      pending({ id: 'debian', type: 'packages', target: { kind: 'machine', id: 'mini', name: 'Mini' } }),
      app('nextcloud.postgres', 'postgres:17'),
      app('vaultwarden', 'vaultwarden/server:1'),
    ];
    const order = inOrder(list.map((one) => ({ pending: one, secure: one.id === 'vaultwarden' })));
    expect(order.map((one) => one.pending.id)).toEqual([
      'nextcloud.postgres',
      'vaultwarden',
      'nextcloud',
      'debian',
      'site',
    ]);
  });
  test('parts of one project go together', () => {
    const offer = { repo: 'https://github.com/henrygd/beszel' } as Pending['offer'];
    const list = [
      app('beszel', 'henrygd/beszel:1', { offer }),
      app('other', 'x/y:1'),
      app('beszel-agent', 'henrygd/beszel-agent:1', { offer }),
    ];
    expect(grouped(list, true).map((group) => group.map(({ id }) => id))).toEqual([
      ['beszel', 'beszel-agent'],
      ['other'],
    ]);
    expect(grouped(list, false)).toHaveLength(3);
    expect(grouped(list, true, ({ id }) => id)).toHaveLength(3);
  });
});

test('the preview counts what the rules would have done', () => {
  const base = { grade: 'ok' as const, secure: false, failed: false };
  const list = [
    { ...base, at: now - DAY, size: 'patch' as const, releasedAt: now - 2 * DAY },
    { ...base, at: now - 2 * DAY, size: 'major' as const, releasedAt: now - 3 * DAY, failed: true },
    {
      ...base,
      at: now - 3 * DAY,
      size: 'patch' as const,
      releasedAt: now - 3 * DAY,
      failed: true,
      replacedAt: now - 2 * DAY,
    },
    { ...base, at: now - 40 * DAY, size: 'patch' as const, releasedAt: null },
  ];
  expect(preview(list, firstRules, now)).toMatchObject({ automatic: 2, manual: 1, prevented: 1 });
  expect(preview(list, { ...firstRules, age: 3 }, now)).toMatchObject({ automatic: 1, manual: 1, prevented: 2 });
  expect(preview(list, firstRules, now).days).toHaveLength(30);
});

test.each([
  ['1.35.5', '>=1.34.0-0', true],
  ['v1.33.4+k3s1', '>=1.34.0-0', false],
  ['1.35.5', '>= 1.22.0-0', true],
  ['1.35.5', '^1.8.0-0', true],
  ['1.35.5', '>=1.21.0-0 <1.35.0', false],
  ['1.35.5', '~1.35.0', true],
  ['1.35.5', '1.20 - 1.34 || 1.35.x', true],
  ['1.35.5', '>1.35', false],
])('Kubernetes %s in %s is %s', (version, range, fits) => expect(inRange(version, range)).toBe(fits));
