import { expect, test } from 'vitest';
import { homeDevice, macOf, makerOf, signalOf, startOf } from '../device.ts';

test('takes the best name and the same id for every way to write an address', () => {
  const mac = '02-00-5E-00-53-01';
  expect(homeDevice({ mac, given: 'Phone of Alex', host: 'alex-phone.lan', ips: ['192.0.2.30'] })).toMatchObject({
    id: '02:00:5e:00:53:01',
    name: 'Phone of Alex',
    type: 'phone',
    macs: ['02:00:5e:00:53:01'],
    hostnames: ['alex-phone.lan'],
  });
  expect(homeDevice({ mac, host: 'alex-phone.lan' }).name).toBe('alex-phone');
  expect(homeDevice({ mac, host: '*', ips: [null, '0.0.0.0', '192.0.2.30'] }).name).toBe('192.0.2.30');
  expect(homeDevice({ mac: '00:00:00:00:00:00', ips: ['192.0.2.30'] })).toMatchObject({ id: '192.0.2.30' });
});

test('guesses what a device is', () => {
  const typeOf = (host: string, maker?: string, os?: string) => homeDevice({ host, maker, os }).type;
  expect(typeOf('doorbell')).toBe('camera');
  expect(typeOf('shelly-plug-s')).toBe('smart');
  expect(typeOf('x1', 'Espressif Inc.')).toBe('smart');
  expect(typeOf('x2', 'Synology Incorporated')).toBe('nas');
  expect(typeOf('x3', undefined, 'iOS')).toBe('phone');
  expect(typeOf('x4')).toBeUndefined();
});

test('cleans makers, addresses, signals and start times', () => {
  expect(makerOf('Apple, Inc.')).toBe('Apple');
  expect(makerOf('LG Electronics (Mobile Communications)')).toBe('LG');
  expect(makerOf('(Unknown: locally administered)')).toBeUndefined();
  expect(macOf('0200.5e00.5301')).toBe('02:00:5e:00:53:01');
  expect(macOf('unknown')).toBeUndefined();
  expect([-30, -75, -110].map(signalOf)).toEqual([100, 50, 0]);
  expect(startOf(3600, 1_800_000_000_000)).toBe(1_799_996_400_000);
  expect(startOf(0)).toBeUndefined();
});
