import type { SeriesPoint } from '@labstead/protocol';
import { increase, type Point } from '@labstead/sdk';
import { DAY, measure, say, spanOf } from '@labstead/sdk/recipe';
import { z } from 'zod';
import { messageOf } from '../../problem.ts';
import { distance, hour, moment, span, unitsOf } from './clock.ts';
import { needItem } from './read.ts';
import { number } from './show.ts';
import { clip, many, oneLine } from './text.ts';
import { type Hand, Refusal, skill } from './types.ts';

const YEARS = 730 * DAY;
export const periodOf = (text: string) => {
  const length = spanOf(text);
  if (length === undefined || length > YEARS || length < 60_000) {
    throw new Refusal(`"${oneLine(text, 20)}" is not a period. Write 1h, 24h, 7d, 30d or 1y`);
  }
  return length;
};
const real = (points: readonly SeriesPoint[]): Point[] =>
  points.flatMap(([time, value]) => (value === null ? [] : [[time, value] as const]));
const thin = <T>(list: readonly T[], most: number) => {
  if (list.length <= most) return [...list];
  return Array.from({ length: most }, (_, i) => list[Math.round((i * (list.length - 1)) / (most - 1))]!);
};
const DOTS = 24;

export const readHistory = skill({
  name: 'read_history',
  title: 'Read history',
  what: 'Reads how numbers changed: lowest, mean, highest, first and last value, and up to 24 points. Only fields marked with history have one. Several fields at once make it easy to compare.',
  input: z.object({
    of: z
      .array(z.object({ kind: z.string().max(80), id: z.string().max(300), field: z.string().max(80) }))
      .min(1)
      .max(6),
    period: z.string().max(10).optional().describe('How far back: 1h, 24h (default), 7d, 30d, 1y'),
  }),
  step: () => ({ icon: 'history', busy: 'Reading history…', done: 'Read the history' }),
  async run({ of, period = '24h' }, { core, sight }) {
    const back = periodOf(period);
    const now = Date.now();
    const targets = of.map(({ kind, id, field }) => {
      const item = needItem(sight, kind, id);
      const own = sight.kindOf(item.kind)!;
      const info = own.fields[field];
      if (!info?.history || info.hidden) {
        const names = Object.entries(own.fields).filter(([, one]) => one.history && !one.hidden);
        throw new Refusal(
          `${item.kind}.${oneLine(field, 40)} has no history. With history: ${names.map(([name]) => name).join(', ') || 'none'}`,
        );
      }
      return { item, field, info };
    });
    const list = await core.series.read(
      targets.map(({ item, field }) => ({ kind: item.kind, id: item.id, field })),
      now - back,
      now,
      240,
    );
    const settings = core.settings.get();
    const when = back > 2 * DAY ? moment : hour;
    const blocks = targets.map(({ item, field, info }) => {
      const series = list.find((one) => one.kind === item.kind && one.id === item.id && one.field === field);
      const points = real(series?.points ?? []);
      const head = `${item.kind} ${item.id} ${field}`;
      if (!points.length) return `${head}: no values in the last ${period}`;
      const values = points.map(([, value]) => value);
      const write = (value: number) => number(value, info, field, core);
      const lows = (series?.points ?? [])
        .map((point) => point[2] ?? point[1])
        .filter((one) => one !== null && one !== undefined);
      const highs = (series?.points ?? [])
        .map((point) => point[3] ?? point[1])
        .filter((one) => one !== null && one !== undefined);
      const top = points.reduce((a, b) => (b[1] > a[1] ? b : a));
      const whole = info.of ? (item as unknown as Record<string, unknown>)[info.of] : undefined;
      const facts = info.counter
        ? [`increase ${write(increase(points))}`]
        : [
            `lowest ${write(Math.min(...lows))}`,
            `mean ${write(values.reduce((a, b) => a + b, 0) / values.length)}`,
            `highest ${write(Math.max(...highs))} at ${when(top[0], settings)}`,
            `first ${write(values[0]!)}`,
            `last ${write(values.at(-1)!)}`,
            ...(typeof whole === 'number' ? [`limit ${write(whole)}`] : []),
          ];
      const dots = thin(points, DOTS).map(([time, value]) => `${when(time, settings)} ${write(value)}`);
      return `${head}, last ${period}: ${facts.join(', ')}\n${dots.join('; ')}`;
    });
    return { text: clip(blocks.join('\n\n'), 7000), done: `Read ${period} of history` };
  },
});

const providers = ({ core }: Hand) => core.plugins.providers('metrics');
const services = (hand: Hand) => [
  ...new Set(providers(hand).map(({ plugin }) => hand.core.plugins.loaded(plugin)?.entry.name ?? plugin)),
];
export const queryMetrics = skill({
  name: 'query_metrics',
  title: 'Query metrics',
  what: (hand) =>
    `Runs one query in ${services(hand).join(' or ')}, in the language of that service, for numbers that no item has. Prefer read_history when a field exists.`,
  input: z.object({
    query: z.string().min(1).max(2000),
    period: z.string().max(10).optional().describe('Default 24h'),
  }),
  offered: (hand) => hand.sight.me.apps === null && providers(hand).length > 0,
  step: () => ({ icon: 'chart', busy: 'Querying metrics…', done: 'Queried metrics' }),
  async run({ query, period = '24h' }, { core: { series, settings } }) {
    const now = Date.now();
    const back = periodOf(period);
    let list: Awaited<ReturnType<typeof series.query>>;
    try {
      list = await series.query(query, now - back, now, 120);
    } catch (error) {
      throw new Refusal(`The query failed: ${oneLine(messageOf(error), 300)}`);
    }
    if (!list.length) return { text: `The query has no result in the last ${period}.` };
    const when = back > 2 * DAY ? moment : hour;
    const digits = (value: number) => String(Number(value.toPrecision(5)));
    const blocks = list.slice(0, 10).map(({ name, points }) => {
      const own = real(points);
      if (!own.length) return `${oneLine(name, 160)}: no values`;
      const values = own.map(([, value]) => value);
      const dots = thin(own, list.length > 3 ? 6 : DOTS).map(
        ([time, value]) => `${when(time, settings.get())} ${digits(value)}`,
      );
      return `${oneLine(name, 160)}: lowest ${digits(Math.min(...values))}, highest ${digits(Math.max(...values))}, last ${digits(values.at(-1)!)}\n${dots.join('; ')}`;
    });
    return {
      text: `${many(list.length, 'series', 'series')}${list.length > 10 ? ', first 10 shown' : ''}\n${clip(blocks.join('\n'), 6500)}`,
      foreign: true,
    };
  },
});

const share = (points: Point[]) => points.reduce((sum, [, value]) => sum + value, 0) / points.length;
const outages = (points: Point[]) => {
  const list: { from: number; to: number | null }[] = [];
  for (const [time, value] of points) {
    const last = list.at(-1);
    if (value < 100 && (!last || last.to !== null)) list.push({ from: time, to: null });
    else if (value >= 100 && last && last.to === null) last.to = time;
  }
  return list;
};
export const checkUptime = skill({
  name: 'check_uptime',
  title: 'Check uptime',
  what: 'Uptime and response time of apps and sites from their checks, with the last outages. Leave app out for all checks together, lowest uptime first.',
  input: z.object({
    app: z.string().max(300).optional().describe('Id or name of an app'),
    period: z.string().max(10).optional().describe('Default 30d'),
  }),
  offered: ({ sight }) => Boolean(sight.kindOf('check')),
  step: () => ({ icon: 'activity', busy: 'Checking uptime…', done: 'Checked uptime' }),
  async run({ app, period = '30d' }, { core: { series, settings }, sight }) {
    const back = periodOf(period);
    const now = Date.now();
    const target = app ? (sight.pick('app', app) ?? sight.pick('check', app)) : undefined;
    if (app && !target) throw new Refusal(`There is no app or check "${oneLine(app, 60)}"`);
    const checks = sight
      .items('check')
      .filter((check) => !target || check.id === target.id || check.app === target.id)
      .slice(0, 60);
    if (!checks.length)
      return { text: `No check watches ${target?.name ?? 'anything'} yet, so its uptime is unknown.` };
    const list = await series.read(
      checks.map(({ id }) => ({ kind: 'check', id, field: 'up' })),
      now - back,
      now,
      target ? 1000 : 400,
    );
    const rows = checks
      .map((check) => {
        const points = real(list.find((one) => one.id === check.id)?.points ?? []);
        return { check, points, up: points.length ? share(points) : null };
      })
      .sort((a, b) => (a.up ?? 101) - (b.up ?? 101));
    const units = unitsOf(settings.get());
    const lines = rows.slice(0, target ? 10 : 25).map(({ check, points, up }) => {
      const fields = check as unknown as { state?: string; responseTime?: number; problem?: string };
      const gone = outages(points);
      const last = gone
        .slice(target ? -5 : -1)
        .map(
          ({ from, to }) =>
            `${moment(from, settings.get())} for ${to ? span(to - from) : `${span(now - from)} and still down`}`,
        );
      return [
        `- ${check.name} (${check.id}): ${fields.state ?? 'unknown'}`,
        up === null ? 'no history yet' : `uptime ${up >= 99.995 ? '100' : up.toFixed(2)}%`,
        fields.responseTime !== undefined &&
          `answers in ${say(measure(fields.responseTime, { type: 'duration' }, '', units))}`,
        fields.problem && oneLine(fields.problem, 100),
        gone.length
          ? `${many(gone.length, 'outage')}, ${target ? 'newest' : 'last'}: ${last.join('; ')}`
          : up !== null && 'no outages',
        points.length > 1 && points[0]![0] > now - back + 2 * DAY && `measured since ${distance(points[0]![0], now)}`,
      ]
        .filter(Boolean)
        .join(', ');
    });
    const known = rows.filter((row) => row.up !== null);
    const mean = known.length ? known.reduce((sum, row) => sum + row.up!, 0) / known.length : null;
    return {
      text: clip(
        [
          `${many(checks.length, 'check')} over ${period}${mean === null || target ? '' : `, mean uptime ${mean.toFixed(2)}%`}`,
          ...lines,
          rows.length > lines.length && `${rows.length - lines.length} more with a higher uptime`,
        ]
          .filter(Boolean)
          .join('\n'),
        6500,
      ),
      done: `Checked ${many(checks.length, 'check')}`,
    };
  },
});
