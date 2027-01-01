import type { Draft, event } from '@labstead/sdk';
import { timeOf } from './clock.ts';
import { dsm } from './dsm.ts';
import type { NasLab } from './options.ts';
import type { LogEntry } from './shapes.ts';

type EventItem = Draft<typeof event>;

const READ = 200;
const MOST = 50;
const levels: Record<string, EventItem['level']> = { warn: 'look', warning: 'look', err: 'bad', error: 'bad' };
const personal = /\b(User|Host|Client)\b|\d+\.\d+\.\d+\.\d+/;
const leftOut = /backup|snapshot|replicat/i;
const kinds: [pattern: RegExp, type: EventItem['type'], name: string][] = [
  [/improper shutdown/i, 'outage', 'Improper shutdown'],
  [/started to boot up/i, 'reboot', 'Started'],
  [/(power failure|on battery|power (?:was|is) (?:lost|cut))/i, 'outage', 'Power outage'],
];

const bare = (text: string) => text.replace(/\[([^\]]*)\]/g, '$1').trim();

export function eventOf({ time, level, descr }: LogEntry): EventItem | undefined {
  const at = timeOf(time);
  if (at === undefined || personal.test(descr) || leftOut.test(descr)) return undefined;
  const [, type, name] = kinds.find(([pattern]) => pattern.test(descr)) ?? [];
  if (!type && !levels[level]) return undefined;
  const reason = bare(descr).slice(0, 200);
  return {
    id: `${at}/${reason.slice(0, 60)}`,
    name: name ?? 'DSM',
    machine: 'system',
    at,
    type: type ?? 'other',
    reason,
    level: levels[level] ?? 'info',
  };
}

export async function collectEvents(lab: NasLab) {
  const { items = [] } = await dsm<{ items?: LogEntry[] }>(lab, 'SYNO.Core.SyslogClient.Log', 'list', {
    start: 0,
    limit: READ,
    logtype: 'system',
  });
  const found = new Map(items.flatMap((entry) => eventOf(entry) ?? []).map((one) => [one.id, one]));
  return { event: [...found.values()].slice(0, MOST) };
}
