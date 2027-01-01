import { expect, it } from 'vitest';
import { command } from '../src/act.ts';
import { collectUps } from '../src/collect.ts';
import { words } from '../src/nut.ts';
import type { UpsLab } from '../src/options.ts';
import { list, nutServer } from './wire.ts';

const healthy = {
  'LIST UPS': list('UPS', 'UPS rack "Rack UPS"'),
  'LIST VAR rack': list(
    'VAR rack',
    'VAR rack battery.charge "97"',
    'VAR rack battery.runtime "2340"',
    'VAR rack device.mfr "Eaton"',
    'VAR rack device.model "5E 1100i"',
    'VAR rack input.voltage "231.4"',
    'VAR rack ups.load "23"',
    'VAR rack ups.realpower.nominal "660"',
    'VAR rack ups.status "OL CHRG"',
  ),
  'LIST CMD rack': list('CMD rack', 'CMD rack beeper.mute', 'CMD rack test.battery.start.quick'),
  VER: 'Network UPS Tools upsd 2.8.1 - https://www.networkupstools.org/\n',
};
let count = 0;

function setup(answers: Record<string, string>, config: Record<string, string> = {}) {
  const server = nutServer(answers);
  const kept = new Map<string, unknown>();
  const refreshed: (string | undefined)[] = [];
  const lab = {
    config: { address: `192.0.2.${++count}`, ...config },
    secret: (name: string) => `<${name}>`,
    tcp: server.open,
    refresh: (name?: string) => refreshed.push(name),
    keep: {
      get: async (key: string) => kept.get(key),
      set: async (key: string, value: unknown) => void kept.set(key, value),
    },
  } as unknown as UpsLab;
  return { lab, sent: server.sent, refreshed };
}
const rack = { id: 'rack' } as Parameters<typeof command>[1];

it('reads quotes and escapes', () => {
  expect(words('UPS rack "A \\"big\\" \\\\ one"')).toEqual(['UPS', 'rack', 'A "big" \\ one']);
});

it('shows a UPS with its battery', async () => {
  const { lab } = setup(healthy);
  const { ups, issue, event } = await collectUps(lab);
  expect(ups).toMatchObject([
    {
      id: 'rack',
      name: 'Rack UPS',
      state: 'online',
      onBattery: false,
      charge: 97,
      runtime: 2_340_000,
      load: 23,
      input: 231.4,
      model: 'Eaton 5E 1100i',
      cannot: ['test', 'mute'],
    },
  ]);
  expect(ups[0]!.power).toBeCloseTo(151.8);
  expect([issue, event]).toEqual([[], []]);
});

it('remembers an outage until the power is back', async () => {
  const answers = { ...healthy };
  const { lab } = setup(answers);
  answers['LIST VAR rack'] = healthy['LIST VAR rack'].replace('OL CHRG', 'OB DISCHRG LB');
  const during = await collectUps(lab);
  expect(during.ups).toMatchObject([{ onBattery: true }]);
  expect(during.issue).toMatchObject([{ id: 'rack/low', level: 'bad' }]);
  expect(during.event).toMatchObject([{ type: 'outage', endedAt: undefined }]);
  answers['LIST VAR rack'] = healthy['LIST VAR rack'];
  const after = await collectUps(lab);
  expect(after.event).toHaveLength(1);
  expect(after.event[0]!.endedAt).toBeGreaterThanOrEqual(after.event[0]!.at as number);
});

it('keeps the last charge when the UPS is lost', async () => {
  const answers = { ...healthy };
  const { lab } = setup(answers);
  await collectUps(lab);
  answers['LIST VAR rack'] = 'ERR DATA-STALE\n';
  expect((await collectUps(lab)).ups).toMatchObject([{ state: 'offline', charge: 97 }]);
});

it('works without any UPS', async () => {
  const { lab } = setup({ ...healthy, 'LIST UPS': list('UPS') });
  expect(await collectUps(lab)).toEqual({ ups: [], issue: [], event: [] });
});

it('signs in and sends the command', async () => {
  const { lab, sent, refreshed } = setup(
    {
      ...healthy,
      'USERNAME pilot': 'OK\n',
      'PASSWORD <password>': 'OK\n',
      'INSTCMD rack test.battery.start.quick': 'OK\n',
      'INSTCMD rack beeper.mute': 'ERR ACCESS-DENIED\n',
    },
    { user: 'pilot' },
  );
  await command(lab, rack, 'testCommand');
  expect(sent.slice(-3)).toEqual(['USERNAME pilot', 'PASSWORD <password>', 'INSTCMD rack test.battery.start.quick']);
  expect(refreshed).toEqual(['status']);
  await expect(command(lab, rack, 'muteCommand')).rejects.toMatchObject({
    code: 'denied',
    message: 'The user or password is wrong, or the user may not run commands',
  });
});
