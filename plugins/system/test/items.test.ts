import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { type Checked, readCheck } from '../src/answer.ts';
import { type Known, setsOf, updatesOf } from '../src/items.ts';
import { isNewer } from '../src/releases.ts';

const now = Date.UTC(2027, 0, 1, 12);
const recorded = async (name: string): Promise<Known> => {
  const checked = readCheck(await readFile(new URL(`./fixtures/${name}.txt`, import.meta.url), 'utf8')) as Checked;
  return { checked, checkedAt: now, refreshedAt: now, sets: setsOf(checked, {}, now) };
};

test('makes one update of all packages', async () => {
  const [update, ...more] = updatesOf('mini', await recorded('fedora-45'), 'all', undefined, false);
  expect(more).toEqual([]);
  expect(update).toMatchObject({
    id: 'mini:dnf',
    name: 'Fedora packages',
    machine: 'mini',
    machines: ['mini'],
    state: 'scheduled',
    type: 'packages',
    available: '2027-01-01',
    needs: ['security', 'reboot'],
    severity: 'high',
    undo: false,
  });
  expect(update).not.toHaveProperty('cannot');
});

test('offers only security fixes when that is wanted', async () => {
  const [all] = updatesOf('mini', await recorded('debian-13'), 'all', undefined, false);
  const [secure] = updatesOf('mini', await recorded('debian-13'), 'security', undefined, false);
  expect([all!.packages!.length, secure!.packages!.length]).toEqual([30, 21]);
});

test('leaves a machine to the plugin that already covers it', async () => {
  expect(updatesOf('mini', await recorded('debian-13'), 'all', undefined, true)).toEqual([]);
});

test('shows an update that runs', async () => {
  const busy = { driver: 'apt', work: 'install' as const, startedAt: 5, progress: 40 };
  expect(updatesOf('mini', await recorded('debian-13'), 'all', busy, false)[0]).toMatchObject({
    state: 'installing',
    startedAt: 5,
    progress: 40,
  });
});

test('says what is missing without root rights', async () => {
  const known = await recorded('debian-13');
  known.checked.pending.apt!.allowed = false;
  expect(updatesOf('mini', known, 'all', undefined, false)[0]).toMatchObject({
    cannot: ['updates'],
    problem: 'Root rights are needed to install this',
  });
});

test('shows a new release as information', async () => {
  const known = await recorded('debian-13');
  known.release = { installed: '13.5', available: '14', notes: 'Steps', link: 'https://www.debian.org/releases/' };
  expect(updatesOf('mini', known, 'all', undefined, false).at(-1)).toMatchObject({
    id: 'mini:release',
    installed: '13.5',
    available: '14',
    state: 'review',
    cannot: ['updates'],
  });
});

test('keeps the day of a set of packages until the set changes', async () => {
  const { checked } = await recorded('debian-13');
  const first = setsOf(checked, {}, now);
  const later = now + 3 * 86_400_000;
  expect(setsOf(checked, first, later)).toEqual(first);
  checked.pending.apt!.packages.pop();
  expect(setsOf(checked, first, later).apt!.day).toBe('2027-01-04');
});

test('compares versions of releases', () => {
  expect([isNewer('26.04', '24.04'), isNewer('3.25', '3.25'), isNewer('25.12.7', '24.10.8')]).toEqual([
    true,
    false,
    true,
  ]);
});
