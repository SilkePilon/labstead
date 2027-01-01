import type { Settings } from '@labstead/protocol';
import { measure, say, type Units } from '@labstead/sdk/recipe';

export const unitsOf = ({ units }: Settings): Units => ({
  temperature: units.temperature,
  currency: units.currency,
  energyPrice: units.energyPrice,
});

const parts = new Map<string, Intl.DateTimeFormat>();
const formatter = ({ timeZone, clock }: Settings['units'], withDay: boolean) => {
  const key = `${timeZone} ${clock} ${withDay}`;
  const known = parts.get(key);
  if (known) return known;
  const made = new Intl.DateTimeFormat('en-US', {
    timeZone,
    ...(withDay ? { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' } : {}),
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: clock === 24 ? 'h23' : 'h12',
  });
  if (parts.size > 8) parts.clear();
  parts.set(key, made);
  return made;
};
export const moment = (time: number, settings: Settings) => formatter(settings.units, true).format(time);
export const hour = (time: number, settings: Settings) => formatter(settings.units, false).format(time);
export const span = (ms: number) => say(measure(Math.abs(ms), { type: 'duration' }));
export const distance = (time: number, now = Date.now()) =>
  Math.abs(now - time) < 45_000 ? 'now' : time > now ? `in ${span(time - now)}` : `${span(now - time)} ago`;
