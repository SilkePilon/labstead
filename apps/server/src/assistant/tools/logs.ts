import type { LogLine } from '@labstead/sdk';
import { spanOf } from '@labstead/sdk/recipe';
import { z } from 'zod';
import type { Actor, Core } from '../../core.ts';
import { messageOf } from '../../problem.ts';
import { hour, moment } from './clock.ts';
import { needItem } from './read.ts';
import { appOf } from './sight.ts';
import { fit, many, oneLine, redact } from './text.ts';
import { Refusal, skill } from './types.ts';

const WAIT = 20_000;
const SCAN = 2000;
const bad =
  /\b(error|err|fatal|critical|panic|exception|traceback|failed|failure|denied|refused|timed? ?out|unable|cannot)\b/i;
const levels = ['error', 'warn', 'info', 'debug'] as const;
const levelOf = (line: LogLine) => line.level ?? (bad.test(line.text) ? 'error' : 'info');
const shapeOf = (text: string) =>
  text
    .replace(/\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d\S*/g, '')
    .replace(/0x[\da-f]+|[\da-f]{8,}|\d+/gi, '#')
    .replace(/\s+/g, ' ')
    .trim();

async function collect(core: Core, kind: string, id: string, query: { since: number; search?: string }, actor: Actor) {
  const stop = AbortSignal.any([AbortSignal.timeout(WAIT), ...(actor.signal ? [actor.signal] : [])]);
  const lines: LogLine[] = [];
  const source = core.logs.read(kind, id, { ...query, lines: SCAN, follow: false }, { ...actor, signal: stop });
  const reader = source[Symbol.asyncIterator]();
  const gone = new Promise<never>((_, fail) =>
    stop.addEventListener('abort', () => fail(new Error('Reading the logs took too long')), { once: true }),
  );
  try {
    for (;;) {
      const next = await Promise.race([reader.next(), gone]);
      if (next.done) return { lines, late: false };
      lines.push(next.value);
      if (lines.length > SCAN) lines.shift();
    }
  } catch (error) {
    if (actor.signal?.aborted || !lines.length) throw error;
    return { lines, late: true };
  } finally {
    gone.catch(() => {});
    void reader.return?.(undefined);
  }
}

export const readLogs = skill({
  name: 'read_logs',
  title: 'Read logs',
  what: 'Reads log lines of an app, container or machine, newest last. Lines that repeat are joined with their count. Start with level "error", leave level out for the lines around a moment.',
  input: z.object({
    kind: z.string().max(80).describe('Mostly app'),
    id: z.string().max(300),
    since: z.string().max(10).optional().describe('How far back, such as 30m, 6h or 2d. Default 24h'),
    level: z.enum(levels).optional().describe('This level and worse'),
    search: z.string().max(100).optional().describe('Only lines with this text'),
    lines: z.number().int().min(1).max(120).optional().describe('Default 40'),
  }),
  offered: ({ sight }) => sight.may('logs', sight.me.apps?.[0]) === 'allow',
  step: () => ({ icon: 'terminal', busy: 'Reading logs…', done: 'Read the logs' }),
  async run({ kind, id, since = '24h', level, search, lines: most = 40 }, { core, sight, who, signal }) {
    const item = needItem(sight, kind, id);
    if (sight.may('logs', appOf(item)) !== 'allow') throw new Refusal('This account may not read logs');
    if (!core.plugins.able(item.kind, item.id, 'logs')) {
      throw new Refusal(`No connected plugin can read logs of ${item.kind} ${item.id}`);
    }
    const back = spanOf(since);
    if (back === undefined) throw new Refusal(`"${since}" is not a period. Write 30m, 6h or 2d`);
    const settings = core.settings.get();
    let answer: Awaited<ReturnType<typeof collect>>;
    try {
      answer = await collect(
        core,
        item.kind,
        item.id,
        { since: Date.now() - back, ...(search ? { search } : {}) },
        { me: who.me, signal },
      );
    } catch (error) {
      throw new Refusal(`The logs could not be read: ${oneLine(messageOf(error), 200)}`);
    }
    const worst = level ? levels.indexOf(level) : levels.length;
    const wanted = answer.lines.filter(
      (line) =>
        line.text.trim() &&
        levels.indexOf(levelOf(line)) <= worst &&
        (!search || line.text.toLowerCase().includes(search.toLowerCase())),
    );
    const groups = new Map<string, { line: LogLine; count: number; first?: number }>();
    for (const line of wanted) {
      const key = `${line.from ?? ''} ${shapeOf(line.text)}`;
      const known = groups.get(key);
      groups.delete(key);
      groups.set(key, { line, count: (known?.count ?? 0) + 1, first: known?.first ?? line.time });
    }
    const kept = [...groups.values()].slice(-most);
    const day = back > 86_400_000 ? moment : hour;
    const { text, cut } = fit(
      kept.map(({ line, count }) => {
        const at = line.time ? `${day(line.time, settings)} ` : '';
        const tone = levelOf(line) === 'info' ? '' : `${levelOf(line)} `;
        return `${at}${tone}${line.from ? `[${line.from}] ` : ''}${oneLine(redact(line.text), 320)}${count > 1 ? ` (x${count})` : ''}`;
      }),
      6000,
      true,
    );
    const facts = [
      `${many(wanted.length, 'line')} of ${item.name} in the last ${since}${level ? ` at level ${level} or worse` : ''}`,
      (kept.length < groups.size || cut > 0) && `only the newest ${kept.length - cut} different lines are shown`,
      answer.lines.length >= SCAN && `only the newest ${SCAN} lines were searched`,
      answer.late && 'reading stopped early because it took too long',
    ].filter(Boolean);
    return {
      text: wanted.length
        ? `${facts.join(', ')}.\n${text}`
        : `No ${level ? `${level} ` : ''}lines in the last ${since}.`,
      done: `Read ${many(wanted.length, 'log line')}`,
      foreign: wanted.length > 0,
    };
  },
});
