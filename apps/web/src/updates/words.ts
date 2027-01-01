import type { Past, UpdateStep, Waiting } from '@labstead/protocol';
import { DAY, type Format, HOUR, MINUTE } from '../format';

const sizes: Record<NonNullable<Waiting['size']>, string> = {
  major: 'Major release',
  minor: 'Minor release',
  patch: 'Patch release',
  build: 'New build',
  packages: 'Packages',
};
const types: Record<Waiting['type'], string> = {
  app: 'App',
  chart: 'Chart',
  packages: 'System packages',
  firmware: 'Firmware',
  platform: 'Platform',
  appliance: 'Appliance',
};
export const typeText = ({ type, size, packages }: Pick<Waiting, 'type' | 'size' | 'packages'>, format: Format) =>
  type === 'packages'
    ? packages?.length
      ? format.plural(packages.length, 'package')
      : types.packages
    : type === 'firmware' || !size
      ? types[type]
      : sizes[size];

export const roughly = (ms: number, format: Format) =>
  format.lasted(ms < MINUTE ? Math.max(1000, Math.round(ms / 5000) * 5000) : ms);
export const between = (times: readonly number[], format: Format) => {
  const [low, high] = [Math.min(...times), Math.max(...times)];
  if (!high) return 'no downtime';
  if (low === high || (high >= MINUTE && high < low * 2)) return `about ${roughly(high, format)}`;
  if (high < MINUTE) return `${Math.round(low / 1000)} to ${Math.round(high / 1000)} seconds`;
  return `${!low ? 0 : low < MINUTE || high >= HOUR ? roughly(low, format) : Math.round(low / MINUTE)} to ${roughly(high, format)}`;
};
export const downText = ({ expected }: Waiting['downtime'], format: Format) =>
  expected === null
    ? 'Downtime not measured yet'
    : expected < 1000
      ? 'No downtime'
      : expected < MINUTE - 5000
        ? 'Less than 1 minute of downtime'
        : `About ${roughly(expected, format)} of downtime`;
export const lastText = ({ last, expected }: Waiting['downtime'], format: Format) =>
  last.length > 1
    ? `Last ${last.length} updates: ${between(last, format)}`
    : last.length
      ? `Last update: ${last[0]! < 1000 ? 'no downtime' : roughly(last[0]!, format)}`
      : expected === null
        ? 'Measured during the first update'
        : 'Estimated';

const doings: Record<UpdateStep['id'], string> = {
  write: 'Committing…',
  sync: 'Syncing…',
  stop: 'Stopping…',
  copy: 'Copying data…',
  install: 'Installing…',
  start: 'Starting…',
  verify: 'Verifying…',
};
export const doingOf = (steps: readonly UpdateStep[]) => {
  const step = steps.find(({ state }) => state === 'busy');
  if (!step) return 'Waiting…';
  if (step.name === 'File changed') return 'Editing file…';
  if (step.name === 'Downloaded') return 'Downloading…';
  return doings[step.id];
};
export const whenText = (
  { plannedAt, planned }: Pick<Waiting, 'plannedAt' | 'planned'>,
  now: number,
  format: Format,
) => {
  if (planned === 'idle') return 'On idle';
  if (plannedAt === null) return undefined;
  const left = plannedAt - now;
  if (left < MINUTE) return 'Now';
  return left < DAY ? format.clock(plannedAt) : `In ${format.plural(Math.ceil(left / DAY), 'day')}`;
};

const wall = (time: number, timeZone: string) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(time)
      .map(({ type, value }) => [type, value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
};
export const toWall = wall;
export const fromWall = (text: string, timeZone: string) => {
  const asUtc = Date.parse(`${text}:00Z`);
  const away = (time: number) => Date.parse(`${wall(time, timeZone)}:00Z`) - time;
  const first = asUtc - away(asUtc);
  return asUtc - away(first);
};

export const nextAt = (clock: string, now: number, timeZone: string) => {
  const day = (time: number) => fromWall(`${wall(time, timeZone).slice(0, 10)}T${clock}`, timeZone);
  const today = day(now);
  return today > now ? today : day(now + DAY);
};

export const pastWord: Record<Past['state'], string> = {
  installed: 'Installed',
  failed: 'Failed',
  rolledBack: 'Rolled back',
};
