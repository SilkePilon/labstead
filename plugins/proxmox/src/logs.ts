import type { Item, LogLine, LogQuery } from '@labstead/sdk';
import { read } from './api.ts';
import { ready } from './basics.ts';
import type { TaskEntry } from './events.ts';
import { jobLogPath } from './jobs.ts';
import { memory, nodeOf } from './memory.ts';
import type { ProxmoxLab } from './options.ts';
import { isGuest, ownId, readPlace } from './places.ts';
import { runToEnd } from './runner.ts';
import { sshWorks } from './ssh.ts';
import { taskPath } from './tasks.ts';

interface Entry {
  n: number;
  t: string;
}

const USUAL = 500;
const MOST = 5000;
const AGAIN = '2s';
const MONTHS = 'JanFebMarAprMayJunJulAugSepOctNovDec';

export const levelOf = (text: string): LogLine['level'] => {
  if (/\b(error|fail(ed|ure)?|fatal|panic|critical|denied)\b/i.test(text)) return 'error';
  return /\bwarn(ing)?\b/i.test(text) ? 'warn' : undefined;
};

const FACILITY = /^(\w{3} [ \d]\d \S+ \S+ )\w+\.(\w+) /;
const levels: Record<string, LogLine['level']> = {
  emerg: 'error',
  alert: 'error',
  crit: 'error',
  err: 'error',
  warn: 'warn',
  warning: 'warn',
  debug: 'debug',
};

export function readJournal(line: string, offset: number, now = Date.now()): LogLine {
  const [, month, day, clock, , from, text] =
    /^(\w{3}) ([ \d]\d) (\d\d:\d\d:\d\d) (\S+) ([^:[\s]+(?:\s[^:[]+)?)(?:\[\d+\])?: (.*)$/s.exec(
      line.replace(FACILITY, '$1'),
    ) ?? [];
  if (!month || !clock || text === undefined) return { text: line, level: levelOf(line) };
  const given = FACILITY.exec(line)?.[2];
  const local = new Date(now + offset);
  const at = (year: number) => {
    const number = String(MONTHS.indexOf(month) / 3 + 1).padStart(2, '0');
    return Date.parse(`${year}-${number}-${day!.trim().padStart(2, '0')}T${clock}Z`) - offset;
  };
  const time = at(local.getUTCFullYear());
  return {
    time: time > now + 86_400_000 ? at(local.getUTCFullYear() - 1) : time,
    text,
    from,
    level: given ? levels[given] : levelOf(text),
  };
}

const fits = (search: string | undefined) => {
  const wanted = search?.toLowerCase();
  return ({ text }: LogLine) => wanted === undefined || text.toLowerCase().includes(wanted);
};

async function* journal(lab: ProxmoxLab, node: string, query: LogQuery): AsyncGenerator<LogLine> {
  const { time, localtime } = await read<{ time: number; localtime: number }>(lab, `/nodes/${node}/time`);
  const offset = (localtime - time) * 1000;
  const path = `/nodes/${node}/journal`;
  const ranged = query.since !== undefined || query.until !== undefined;
  const first = ranged
    ? { since: Math.floor((query.since ?? 0) / 1000), until: query.until && Math.ceil(query.until / 1000) }
    : { lastentries: Math.min(query.lines ?? USUAL, MOST) };
  const matches = fits(query.search);
  const clean = (lines: string[]) =>
    lines
      .slice(1, -1)
      .map((line) => readJournal(line, offset))
      .filter(matches);
  let lines = await read<string[]>(lab, path, first, '60s');
  yield* clean(lines).slice(-Math.min(query.lines ?? MOST, MOST));
  let cursor = lines.at(-1);
  while (query.follow && cursor) {
    await lab.sleep(AGAIN);
    lines = await read<string[]>(lab, path, { startcursor: cursor });
    if (lines.length < 3) continue;
    yield* clean(lines);
    cursor = lines.at(-1);
  }
}

async function tasksOf(lab: ProxmoxLab, node: string, vmid: number, query: LogQuery): Promise<LogLine[]> {
  const since = query.since && Math.floor(query.since / 1000);
  const until = query.until && Math.ceil(query.until / 1000);
  const tasks = await read<TaskEntry[]>(lab, `/nodes/${node}/tasks`, { vmid, limit: 15, since, until });
  const lines: LogLine[] = [];
  for (const task of tasks.filter(({ type }) => !/^(vnc|spice|term)/.test(type)).reverse()) {
    const log = await read<Entry[]>(lab, `${taskPath(task.upid)}/log`, { limit: 200 });
    for (const { t } of log) {
      if (t.trim() && t !== 'no content')
        lines.push({ time: task.starttime * 1000, text: t, from: task.type, level: levelOf(t) });
    }
  }
  return lines.filter(fits(query.search)).slice(-(query.lines ?? USUAL));
}

const ISO = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)([+-]\d\d):?(\d\d) \S+ ([^:[\s]+)(?:\[\d+\])?: (.*)$/;
export function readGuestLine(line: string, offset = 0): LogLine {
  const [, time, hours, minutes, from, text] = ISO.exec(line) ?? [];
  if (time === undefined || text === undefined) return readJournal(line, offset);
  return { time: Date.parse(`${time}${hours}:${minutes}`), from, text, level: levelOf(text) };
}

const OWN = /guest-(ping|exec|exec-status) called|guest-exec-status|\.labstead-/;
const offsetOf = (zone: string) => {
  const [, sign, hours, minutes] = /^([+-])(\d\d)(\d\d)$/.exec(zone) ?? [];
  return hours ? (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes)) * 60_000 : 0;
};

async function insideGuest(lab: ProxmoxLab, item: Item, query: LogQuery): Promise<LogLine[] | undefined> {
  const count = Math.min(query.lines ?? USUAL, MOST);
  const range = [
    query.since === undefined ? '' : `--since @${Math.floor(query.since / 1000)}`,
    query.until === undefined ? '' : `--until @${Math.ceil(query.until / 1000)}`,
  ].join(' ');
  const quiet = `grep -vE 'guest-(ping|exec)' | tail -n ${count}`;
  const command = [
    'date +%z; if command -v journalctl >/dev/null;',
    `then journalctl --no-pager -q -o short-iso -n ${count * 4} ${range} | ${quiet};`,
    `else { cat /var/log/messages 2>/dev/null || cat /var/log/syslog; } | ${quiet}; fi`,
  ].join(' ');
  const { code, out } = await runToEnd(lab, item, command);
  const [zone = '', ...lines] = out.trimEnd().split('\n');
  if (code !== 0 || lines.length === 0) return undefined;
  return lines
    .filter((line) => !OWN.test(line))
    .map((line) => readGuestLine(line, offsetOf(zone)))
    .filter(fits(query.search));
}

async function* guestLogs(lab: ProxmoxLab, item: Item, query: LogQuery): AsyncGenerator<LogLine> {
  const id = ownId(item, lab.connection.id);
  const place = readPlace(id);
  if (!isGuest(place)) return;
  const live = memory.resources.some((entry) => entry.id === id && entry.status === 'running');
  const opens = live && (place.type === 'qemu' ? memory.agents.has(id) : await sshWorks(lab));
  const inside = opens ? await insideGuest(lab, item, query).catch(() => undefined) : undefined;
  if (!inside) {
    yield* await tasksOf(lab, nodeOf(place.vmid), place.vmid, query);
    return;
  }
  yield* inside;
  let last = inside.at(-1);
  while (query.follow) {
    await lab.sleep('5s');
    const more = (await insideGuest(lab, item, { ...query, lines: 200 })) ?? [];
    const known = more.findLastIndex((line) => line.text === last?.text && line.time === last?.time);
    const fresh = more.slice(known + 1);
    yield* fresh;
    last = fresh.at(-1) ?? last;
  }
}

export async function* readLogs(
  lab: ProxmoxLab,
  { item, query }: { item: Item; query: LogQuery },
): AsyncGenerator<LogLine> {
  await ready(lab);
  if (item.kind === 'job') {
    const log = await read<Entry[]>(lab, jobLogPath(lab, item), { limit: MOST });
    yield* log
      .filter(({ t }) => t !== 'no content')
      .map(({ t }) => ({ text: t, level: levelOf(t) }))
      .filter(fits(query.search));
    return;
  }
  const place = readPlace(ownId(item, lab.connection.id));
  if (isGuest(place)) yield* guestLogs(lab, item, query);
  else yield* journal(lab, place.node, query);
}
