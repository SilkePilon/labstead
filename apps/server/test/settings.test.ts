import { type FileFault, limits } from '@labstead/protocol';
import { type Kind, standardKinds } from '@labstead/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { firstSettings, unitsFor } from '../src/settings/defaults.ts';
import { startTest, type TestServer, type Visitor } from './kit/server.ts';

it('has a setting for every limit of an alert, with the same start', () => {
  const week = 7 * 86_400_000;
  const used = new Map<string, number>();
  for (const kind of Object.values(standardKinds) as Kind[]) {
    for (const { limit, above, below, within } of Object.values(kind.watch ?? {})) {
      if (!limit || limit === 'jobs' || limit === 'updates') continue;
      const own = within ? (Number.parseInt(within, 10) * 86_400_000) / week : (above ?? below)!;
      used.set(limit, own >= 1e9 && limit === 'waste' ? own / 1e9 : own >= 86_400_000 ? own / 86_400_000 : own);
    }
  }
  expect(Object.fromEntries([...used].sort())).toEqual(Object.fromEntries(Object.entries(limits).sort()));
});

describe('units for a visitor', () => {
  it('follows the region', () => {
    expect(unitsFor({ language: 'en-US', timeZone: 'America/Chicago' })).toMatchObject({
      temperature: 'fahrenheit',
      clock: 12,
      currency: '$',
      timeZone: 'America/Chicago',
    });
    expect(unitsFor({ language: 'en-US', timeZone: 'Europe/Amsterdam' })).toMatchObject({
      temperature: 'celsius',
      clock: 24,
      currency: '€',
    });
    expect(unitsFor({ language: 'en', timeZone: 'Europe/London' })).toMatchObject({ currency: '£' });
    expect(unitsFor({ language: 'en-US', timeZone: 'UTC' })).toMatchObject({ temperature: 'fahrenheit' });
    expect(unitsFor({ language: 'nl' })).toMatchObject({
      temperature: 'celsius',
      clock: 24,
      currency: '€',
      energyPrice: 0.26,
    });
    expect(unitsFor({ language: 'sv-SE' })).toMatchObject({ currency: 'kr', clock: 24 });
    expect(unitsFor({ language: 'not a language!', timeZone: 'Mars/Base' })).toMatchObject({
      currency: '€',
      temperature: 'celsius',
    });
  });
});

describe('settings', () => {
  let server: TestServer;
  let owner: Visitor;
  beforeAll(async () => {
    server = await startTest();
    owner = await server.owner();
  });
  afterAll(() => server.clean());

  it('merges a part without touching the rest', async () => {
    await owner.call('settings.save', { units: { clock: 12 }, limits: { disk: 70, own: null } });
    const saved = await owner.call('settings.save', { look: { size: 110 } });
    expect(saved.units).toMatchObject({ clock: 12, temperature: 'celsius', timeZone: 'Europe/Amsterdam' });
    expect(saved.limits).toMatchObject({ disk: 70, memory: 90, own: null });
    expect(saved.look).toMatchObject({ size: 110, corners: 'round' });
  });
  it('refuses wrong values with words', async () => {
    await expect(owner.call('settings.save', { units: { timeZone: 'Mars/Base' } })).rejects.toThrow('not a time zone');
    await expect(owner.call('settings.save', { look: { accent: 'red' } })).rejects.toMatchObject({
      status: 422,
      answer: { fields: { 'look.accent': expect.any(String) } },
    });
    const guest = await server.join(owner, 'Kim', 'member');
    await expect(guest.call('settings.save', { name: 'Mine' })).rejects.toThrow('Kim is not allowed to manage access');
  });
  it('repairs old and broken values', async () => {
    const other = await startTest();
    const { db, settings } = other.core;
    const old = {
      ...firstSettings(),
      name: 'Lab',
      look: { accent: 'blue', size: 125 },
      save: 'never',
      limits: { disk: 60, memory: 'a lot' },
      gone: true,
    };
    db.run(
      'INSERT INTO settings_state (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value',
      'settings',
      JSON.stringify(old),
    );
    const { createSettings } = await import('../src/settings/index.ts');
    const again = Object.create(other.core, { db: { value: { ...db, migrate() {} } } });
    const fresh = createSettings(again).get();
    expect(fresh).toMatchObject({
      name: 'Lab',
      look: { accent: '#a8c8ff', size: 125, motion: true },
      save: 'direct',
      limits: { disk: 60, memory: 90 },
    });
    expect(fresh).not.toHaveProperty('gone');
    expect(other.lines.join('')).toMatch(/not valid .*look\.accent, save, limits\.memory/);
    db.run("UPDATE settings_state SET value = '{broken' WHERE name = 'settings'");
    expect(createSettings(again).get().name).toBe('Home');
    expect(settings.get().name).toBe('Home');
    await other.clean();
  });
});

describe('homelab.yaml', () => {
  let server: TestServer;
  let owner: Visitor;
  const names: { now: Record<string, string> } = { now: { jellyfin: 'Films' } };
  beforeAll(async () => {
    server = await startTest();
    owner = await server.owner();
    await owner.call('boards.save', {
      id: 'hallway',
      name: 'Hallway',
      icon: 'door',
      widgets: [
        { id: 'a', kind: 'lights', size: '2x1' },
        { id: 'b', kind: 'cpu', size: '1x1', title: 'Processor' },
      ],
    });
    server.core.settings.section({
      key: 'names',
      write: () => names.now,
      read: (value, line) => {
        const next = (value ?? {}) as Record<string, string>;
        const faults: FileFault[] = Object.keys(next)
          .filter((id) => id === 'nothing')
          .map((id) => ({ line: line('names', id), text: `Unknown app “${id}”` }));
        return {
          faults,
          changes: JSON.stringify(next) === JSON.stringify(names.now) ? [] : ['names'],
          apply: () => void (names.now = next),
        };
      },
    });
  });
  afterAll(() => server.clean());
  const text = async () => (await owner.call('settings.file', {})).text;

  it('writes everything and reads it back without changes', async () => {
    const file = await text();
    expect(file).toContain('name: Home\nassistant: off\nsave_changes: directly');
    expect(file).toContain('units:\n  temperature: celsius\n  time: 24-hour');
    expect(file).toContain('accent: "#a8c8ff"');
    expect(file).toContain(
      'pages:\n  hallway:\n    name: Hallway\n    icon: door\n    widgets:\n      - lights\n      - cpu small "Processor"',
    );
    expect(await owner.call('settings.check', { text: file })).toEqual({ faults: [], changes: [] });
  });
  it('gives the line of every mistake and applies nothing', async () => {
    const wrong = [
      'name: Lab',
      'colour: red',
      'units:',
      '  temperature: kelvin',
      '  energy_price: -4',
      'attention:',
      '  disk_above: 20',
      '  send_to: push, pigeon',
      'names:',
      '  nothing: X',
      'pages:',
      '  hall:',
      '    widgets:',
      '      - lights',
      '      - "cpu huge"',
      '  other: automatic',
    ].join('\n');
    const { faults } = await owner.call('settings.apply', { text: wrong });
    expect(faults).toEqual([
      { line: 2, text: 'Unknown setting “colour”' },
      { line: 4, text: 'Use celsius, fahrenheit' },
      { line: 5, text: 'Use a number from 0 to 1000' },
      { line: 7, text: 'Use a number from 50 to 99' },
      { line: 8, text: 'Unknown channel “pigeon”' },
      { line: 10, text: 'Unknown app “nothing”' },
      { line: 15, text: 'Unknown widget “cpu huge”' },
      { line: 16, text: '“other” has no automatic layout' },
    ]);
    expect(server.core.settings.get().name).toBe('Home');
    expect((await owner.call('settings.check', { text: 'name: Lab\nunits:\n  time: [1' })).faults[0]).toMatchObject({
      line: expect.any(Number),
    });
    expect((await owner.call('settings.check', { text: '- a\n- b' })).faults).toEqual([
      { line: 1, text: 'Expected “name: value”' },
    ]);
    expect((await owner.call('settings.check', { text: 'pages: {}' })).faults).toEqual([
      { line: 1, text: 'At least one page is required' },
    ]);
  });
  it('applies a file, and keeps comments when something changes later', async () => {
    const file = `# My lab
name: Lab # short

units:
  # We pay per hour
  energy_price: 0.31
  currency: €

attention:
  disk_above: off
  quiet_hours: 23:00 to 07:00
  send_to: push, ntfy

pages:
  hallway:
    name: Hallway
    widgets:
      - lights # by the door
      - widget: cpu
        size: small
        warn: 80
  tv:
    name: TV
    widgets: [streams large]
`;
    const check = await owner.call('settings.check', { text: file });
    expect(check.changes).toEqual(
      expect.arrayContaining([
        'name: Home to Lab',
        'energy_price: 0.26 to 0.31',
        'disk_above: 85 to off',
        'New page TV',
        'Change page Hallway',
      ]),
    );
    expect(await owner.call('settings.apply', { text: file })).toEqual({ faults: [] });
    expect(server.core.settings.get()).toMatchObject({
      name: 'Lab',
      limits: { disk: null },
      alerts: { channels: ['push', 'ntfy'], quiet: { from: '23:00', to: '07:00' } },
    });
    expect(server.core.boards.all()).toMatchObject([
      {
        id: 'hallway',
        widgets: [
          { id: 'a', kind: 'lights' },
          { id: 'b', kind: 'cpu', warn: 80 },
        ],
      },
      { id: 'tv', widgets: [{ kind: 'streams', size: '2x2' }] },
    ]);

    await owner.call('settings.save', { units: { energyPrice: 0.4 } });
    const next = await text();
    for (const kept of [
      '# My lab',
      'name: Lab # short',
      '# We pay per hour',
      'energy_price: 0.4',
      '- lights # by the door',
    ])
      expect(next).toContain(kept);
    expect(next).toContain('temperature: celsius');
    expect(await owner.call('settings.check', { text: next })).toEqual({ faults: [], changes: [] });
  });
  it('can not be blown up with references', async () => {
    const bomb = [
      'a: &a [x,x,x,x,x,x,x,x,x]',
      ...'bcdefgh'.split('').map((name, at) => `${name}: &${name} [${Array(9).fill(`*${'abcdefgh'[at]}`).join(',')}]`),
    ].join('\n');
    expect((await owner.call('settings.check', { text: bomb })).faults).toHaveLength(1);
  });
});
