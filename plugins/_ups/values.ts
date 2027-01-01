import { numberOf, powerOf, type Reading, shareOf } from './reading.ts';

const TESTS = ['test.battery.start.quick', 'test.battery.start', 'test.battery.start.deep'];
const MUTES = ['beeper.mute', 'beeper.disable'];

const short = (maker: string | undefined) => maker?.replace(/^american power conversion$/i, 'APC');

export const nameOf = (description: string | undefined) =>
  description && !/unavailable/i.test(description) ? description : undefined;

export function readingOf(
  id: string,
  description: string | undefined,
  values: Record<string, string>,
  known: string[],
): Omit<Reading, 'id'> {
  const flags = new Set((values['ups.status'] ?? '').split(/\s+/));
  const maker = short(values['device.mfr'] ?? values['ups.mfr']);
  const product = values['device.model'] ?? values['ups.model'];
  const model = product && maker && !product.startsWith(maker) ? `${maker} ${product}` : product;
  const load = shareOf(numberOf(values['ups.load']));
  const runtime = numberOf(values['battery.runtime']);
  return {
    name: nameOf(description) ?? model ?? id,
    model,
    online: !flags.has('OFF') && flags.size > 0 && !flags.has(''),
    onBattery: flags.has('OB'),
    charge: shareOf(numberOf(values['battery.charge'])),
    load,
    power: numberOf(values['ups.realpower']) ?? powerOf(load, numberOf(values['ups.realpower.nominal'])),
    runtime: runtime === undefined ? undefined : runtime * 1000,
    input: numberOf(values['input.voltage']),
    serial: values['device.serial'] ?? values['ups.serial'],
    low: flags.has('LB'),
    worn: flags.has('RB'),
    overloaded: flags.has('OVER'),
    testFailed: /fail|bad/i.test(values['ups.test.result'] ?? ''),
    testCommand: TESTS.find((name) => known.includes(name)),
    muteCommand: MUTES.find((name) => known.includes(name)),
  };
}

export const lost = (id: string, name: string): Reading => ({
  id,
  name,
  online: false,
  onBattery: false,
  low: false,
  worn: false,
  overloaded: false,
  testFailed: false,
});
