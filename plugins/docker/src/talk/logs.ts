import type { Item, LogLine, LogQuery } from '@labstead/sdk';
import { findTarget } from '../act/find.ts';
import type { Unit } from '../apps/unit.ts';
import { withoutColors } from '../engine/bytes.ts';
import { explain } from '../engine/errors.ts';
import { frameLines, rawFrames, readFrames } from '../engine/frames.ts';
import type { AnyLab } from '../engine/types.ts';

const stamp = /^(\d{4}-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:\d\d)) ?/;

export function toLine(text: string, from: string | undefined): LogLine {
  const found = stamp.exec(text);
  const time = found ? Date.parse(found[1]!) : Number.NaN;
  const rest = (found ? text.slice(found[0].length) : text).replace(/\r$/, '');
  const last = rest.includes('\r') ? rest.slice(rest.lastIndexOf('\r') + 1) : rest;
  return { ...(Number.isNaN(time) ? {} : { time }), text: withoutColors(last), ...(from ? { from } : {}) };
}

const seconds = (time: number) => (time / 1000).toFixed(3);

async function* readUnit(
  lab: AnyLab,
  unit: Unit,
  query: LogQuery,
  from: string | undefined,
  tail: number | 'all',
): AsyncGenerator<LogLine> {
  const { since, until, follow, search } = query;
  const answer = await lab.fetch(`/containers/${unit.seen.Id}/logs`, {
    query: {
      stdout: true,
      stderr: true,
      timestamps: true,
      follow: follow ?? false,
      tail,
      since: since === undefined ? undefined : seconds(since),
      until: until === undefined ? undefined : seconds(until),
    },
    timeout: '60s',
  });
  if (!answer.ok) {
    const text = await answer.text();
    if (/does not support reading/i.test(text)) {
      const driver = unit.details?.HostConfig.LogConfig?.Type ?? 'other';
      throw new Error(`${unit.name} sends its logs away with the log driver "${driver}", so Docker cannot read them`);
    }
    throw explain(new Error(text), `Logs of ${unit.name}`);
  }
  const tty = unit.details?.Config.Tty ?? false;
  const wanted = search?.toLowerCase();
  for await (const { text } of frameLines(tty ? rawFrames(answer.chunks()) : readFrames(answer.chunks()))) {
    const line = toLine(text, from);
    if (!wanted || line.text.toLowerCase().includes(wanted)) yield line;
  }
}

export async function* merge<T>(streams: AsyncGenerator<T>[]): AsyncGenerator<T> {
  const waiting = new Map(streams.map((stream) => [stream, stream.next().then((step) => ({ stream, step }))]));
  try {
    while (waiting.size > 0) {
      const { stream, step } = await Promise.race(waiting.values());
      if (step.done) waiting.delete(stream);
      else {
        waiting.set(
          stream,
          stream.next().then((next) => ({ stream, step: next })),
        );
        yield step.value;
      }
    }
  } finally {
    for (const stream of waiting.keys()) void stream.return(undefined);
  }
}

const LINES = 500;

async function past(lab: AnyLab, units: Unit[], query: LogQuery, named: boolean): Promise<LogLine[]> {
  const { lines = LINES, search, since } = query;
  const tail = since !== undefined ? 'all' : search ? Math.max(lines * 20, 10_000) : lines;
  const lists = await Promise.all(
    units.map(async (unit) => {
      const found: LogLine[] = [];
      for await (const line of readUnit(lab, unit, { ...query, follow: false }, named ? unit.name : undefined, tail)) {
        found.push(line);
        if (found.length > lines * 2) found.splice(0, lines);
      }
      return found;
    }),
  );
  return lists
    .flat()
    .sort((a, b) => (a.time ?? 0) - (b.time ?? 0))
    .slice(-lines);
}

export async function* logsOf(lab: AnyLab, units: Unit[], query: LogQuery): AsyncGenerator<LogLine> {
  const named = units.length > 1;
  const until = query.until ?? (query.follow ? Date.now() : undefined);
  const before = await past(lab, units, { ...query, ...(until === undefined ? {} : { until }) }, named);
  yield* before;
  if (!query.follow) return;
  const from = { ...query, until: undefined, since: until! };
  yield* merge(units.map((unit) => readUnit(lab, unit, from, named ? unit.name : undefined, 'all')));
}

export async function* readLogs(
  lab: AnyLab,
  { item, query }: { item: Item; query: LogQuery },
): AsyncGenerator<LogLine> {
  const { units } = await findTarget(lab, item);
  yield* logsOf(lab, units, query);
}
