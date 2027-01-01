const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const shiftAt = (time: number, zone: string) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  }).formatToParts(time);
  const at = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const local = Date.UTC(at('year'), at('month') - 1, at('day'), at('hour'), at('minute'));
  return local - Math.floor(time / 60_000) * 60_000;
};
const safeZone = (zone: string) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return zone;
  } catch {
    return 'UTC';
  }
};
export const nextNight = (now: number, zone: string, hour = 3): number => {
  const place = safeZone(zone);
  const midnight = Math.floor((now + shiftAt(now, place)) / DAY) * DAY;
  for (let day = 0; ; day++) {
    const local = midnight + day * DAY + hour * HOUR;
    const time = local - shiftAt(local - shiftAt(now, place), place);
    if (time > now) return time;
  }
};
