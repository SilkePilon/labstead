import type { Lab, LogLine, LogQuery } from '@labstead/sdk';
import { quote } from './quote.ts';

const levels = ['error', 'error', 'error', 'error', 'warn', 'info', 'info', 'debug'] as const;
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

interface Entry {
  __REALTIME_TIMESTAMP?: string;
  PRIORITY?: string;
  SYSLOG_IDENTIFIER?: string;
  _SYSTEMD_UNIT?: string;
  MESSAGE?: string | number[] | null;
}

const textOf = (message: Entry['MESSAGE']) =>
  Array.isArray(message) ? new TextDecoder().decode(new Uint8Array(message)) : (message ?? '');

export function readJournal(line: string): LogLine | undefined {
  if (!line.startsWith('{')) return undefined;
  let entry: Entry;
  try {
    entry = JSON.parse(line) as Entry;
  } catch {
    return undefined;
  }
  const text = textOf(entry.MESSAGE);
  if (!text) return undefined;
  const from = entry.SYSLOG_IDENTIFIER ?? entry._SYSTEMD_UNIT;
  return {
    time: Math.round(Number(entry.__REALTIME_TIMESTAMP) / 1000),
    text,
    level: levels[Number(entry.PRIORITY ?? 6)] ?? 'info',
    ...(from ? { from } : {}),
  };
}

export function readSyslog(line: string, now: number, offset: number): LogLine | undefined {
  if (!line.trim()) return undefined;
  const [, iso, isoRest] = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\S*)\s+(.*)$/.exec(line) ?? [];
  const [, month, day, clock, rest] = /^(?:\w{3} )?(\w{3})\s+(\d+) (\d\d:\d\d:\d\d)(?: \d{4})? (.*)$/.exec(line) ?? [];
  const body = isoRest ?? rest;
  if (body === undefined) return { text: line };
  const [, from, text] = /^(?:\S+\s+)?([\w./@-]+)(?:\[\d+\])?: (.*)$/.exec(body) ?? [];
  const said = text ?? body;
  const level = /\b(error|fail(ed|ure)?|fatal|panic)\b|\.(err|crit|alert|emerg)\b/i.test(body)
    ? ('error' as const)
    : /\bwarn(ing)?\b/i.test(body)
      ? ('warn' as const)
      : ('info' as const);
  let time = iso ? Date.parse(iso) : Number.NaN;
  if (month && months.includes(month)) {
    const year = new Date(now).getUTCFullYear();
    const at = (one: number) =>
      Date.parse(`${one}-${String(months.indexOf(month) + 1).padStart(2, '0')}-${day!.padStart(2, '0')}T${clock}Z`) -
      offset * 60_000;
    time = at(year) > now + 86_400_000 ? at(year - 1) : at(year);
  }
  return {
    ...(Number.isFinite(time) ? { time } : {}),
    text: said,
    level,
    ...(from ? { from: from.split('/').at(-1)! } : {}),
  };
}

function commandFor({ since, until, lines = 500, follow = false }: LogQuery): string {
  const span = [since && `--since=@${Math.floor(since / 1000)}`, until && `--until=@${Math.ceil(until / 1000)}`]
    .filter(Boolean)
    .join(' ');
  return `export LC_ALL=C
if command -v journalctl >/dev/null 2>&1 && [ -n "$(journalctl -n 1 -q --no-pager 2>/dev/null)" ]; then
  echo "@journal"
  exec journalctl -q -o json --no-pager -n ${lines} ${span} ${follow ? '-f' : ''}
fi
echo "@syslog $(date +%z)"
for path in /var/log/messages /var/log/syslog /var/log/system.log; do
  [ -r "$path" ] && exec tail -n ${lines} ${follow ? '-f' : ''} "$path"
done
if command -v logread >/dev/null 2>&1; then
  logread | tail -n ${lines}
  ${follow ? 'exec logread -f' : ''}
fi`;
}

const offsetOf = (text: string) => {
  const [, sign, hours, minutes] = /([+-])(\d\d)(\d\d)/.exec(text) ?? [];
  return hours ? (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes)) : 0;
};
const refused = (error: unknown) => ['denied', 'login'].includes((error as { code?: string }).code ?? '');

async function* lines(lab: Pick<Lab, 'ssh'>, command: string, root: boolean): AsyncGenerator<string> {
  let rest = '';
  for await (const chunk of lab.ssh.stream(`sh -c ${quote(command)}`, { root })) {
    if (!('out' in chunk)) continue;
    const found = (rest + chunk.out).split('\n');
    rest = found.pop()!;
    yield* found;
  }
  if (rest) yield rest;
}

export async function* readLogs(lab: Pick<Lab, 'ssh'>, query: LogQuery): AsyncGenerator<LogLine> {
  const command = commandFor(query);
  const wanted = query.search?.toLowerCase();
  let way: 'journal' | 'syslog' | undefined;
  let offset = 0;
  const take = (line: string): LogLine | undefined => {
    if (way === undefined) {
      if (line === '@journal') way = 'journal';
      else if (line.startsWith('@syslog')) {
        way = 'syslog';
        offset = offsetOf(line);
      }
      return undefined;
    }
    const read = way === 'journal' ? readJournal(line) : readSyslog(line, Date.now(), offset);
    if (!read) return undefined;
    if (wanted && !`${read.from ?? ''} ${read.text}`.toLowerCase().includes(wanted)) return undefined;
    if (way === 'syslog' && read.time !== undefined) {
      if (query.since && read.time < query.since) return undefined;
      if (query.until && read.time > query.until) return undefined;
    }
    return read;
  };
  for (const root of [true, false]) {
    try {
      for await (const line of lines(lab, command, root)) {
        const read = take(line);
        if (read) yield read;
      }
      return;
    } catch (error) {
      if (!root || way !== undefined || !refused(error)) throw error;
    }
  }
}
