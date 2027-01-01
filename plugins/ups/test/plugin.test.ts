import { chunks, fault, openPlugin } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { outagesOf } from '../src/apcupsd.ts';
import { counted } from './wire.ts';

const folder = new URL('..', import.meta.url);
const place = '192.0.2.10:3551';
const status = counted(
  'APC      : 001,036,0864',
  'HOSTNAME : nas',
  'VERSION  : 3.14.14 (31 May 2016) debian',
  'UPSNAME  : closet',
  'MODEL    : Back-UPS XS 950U',
  'STATUS   : ONBATT',
  'LINEV    : 0.0 Volts',
  'LOADPCT  : 18.0 Percent',
  'BCHARGE  : 88.0 Percent',
  'TIMELEFT : 21.5 Minutes',
  'NOMPOWER : 480 Watts',
  'SELFTEST : NG',
);
const open = (answer: unknown) =>
  openPlugin(folder, { answers: { [`tcp ${place}`]: answer }, fields: { address: place } });

it('reads an apcupsd server', async () => {
  await using plugin = await open(chunks(status.slice(0, 7), status.slice(7)));
  expect(await plugin.test()).toMatchObject({ name: 'closet', version: '3.14.14', cannot: ['test', 'mute'] });
  const { ups, issue } = await plugin.collect();
  expect(ups).toMatchObject([
    {
      name: 'closet',
      onBattery: true,
      charge: 88,
      load: 18,
      power: 86.4,
      runtime: 1_290_000,
      model: 'Back-UPS XS 950U',
    },
  ]);
  expect(issue).toMatchObject([{ why: 'The last battery test failed', level: 'look' }]);
});

it('finds outages in the event list', () => {
  const at = Date.parse('2027-01-01T03:00:00Z');
  expect(
    outagesOf([
      '2027-01-01 03:00:00 +0000  Power failure.',
      '2027-01-01 03:00:06 +0000  Running on UPS batteries.',
      '2027-01-01 03:04:00 +0000  Mains returned. No longer on UPS batteries.',
      '2027-01-01 03:04:00 +0000  Power is back. UPS running on mains.',
      '2027-01-01 05:00:00 +0000  Power failure.',
    ]),
  ).toEqual([
    { ups: 'ups', at, endedAt: at + 240_000 },
    { ups: 'ups', at: at + 7_200_000 },
  ]);
});

it('says that nothing answers, or something else does', async () => {
  await using closed = await open(fault('refused'));
  await expect(closed.test()).rejects.toMatchObject({ code: 'refused' });
  await using other = await open(chunks('SSH-2.0-OpenSSH_10.0\r\n'));
  await expect(other.test()).rejects.toThrow('No NUT or apcupsd server answers there');
});

it('asks with the length in front', async () => {
  await using plugin = await open(chunks(status));
  await plugin.test();
  expect(plugin.sent[0]!.typed).toEqual([new Uint8Array([0, 6, ...new TextEncoder().encode('status')])]);
});
