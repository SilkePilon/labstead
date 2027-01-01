import { app, type Draft, type Item, type LogLine, type LogQuery, part } from '@labstead/sdk';
import { type Any, DAY, HOUR, MINUTE } from '../../_media/api.ts';
import { type Choice, type Labels, matchApps, queryOf, type Shown } from './match.ts';

interface Stream {
  stream: Labels;
  values: [nanoseconds: string, line: string][];
}
interface Row {
  at: string;
  text: string;
  from: string;
}

const LINES = 500;
const MOST = 5000;
const LOOKED = 7 * DAY;
const MADE = 5 * MINUTE;
const PAUSE = '2s';
const nano = (time: number) => `${Math.floor(time)}000000`;
const next = (at: string) => String(BigInt(at) + 1n);

let found: { at: number; choices: Map<string, Choice> } | undefined;

export async function readSeries(lab: Any, age: number): Promise<Labels[]> {
  const now = Date.now();
  const { data } = await lab.get<{ data?: Labels[] }>('/loki/api/v1/series', {
    query: { start: nano(now - age), end: nano(now) },
    timeout: '20s',
  });
  return data ?? [];
}

async function readChoices(lab: Any, isNew = false): Promise<Map<string, Choice>> {
  if (!isNew && found && Date.now() - found.at < MADE) return found.choices;
  const [apps, parts, series] = await Promise.all([lab.items(app), lab.items(part), readSeries(lab, DAY)]);
  const shown = apps.map(
    ({ id, name, space }): Shown => ({
      id,
      name,
      ...(space && { space }),
      parts: parts.filter((one) => one.app === id).map((one) => one.name),
    }),
  );
  found = { at: Date.now(), choices: matchApps(shown, series) };
  return found.choices;
}

export const collectSources = async (lab: Any): Promise<{ app: Draft<typeof app>[] }> => ({
  app: [...(await readChoices(lab, true)).keys()].map((id) => ({ id }) as Draft<typeof app>),
});

async function ask(lab: Any, query: string, more: Record<string, string | number>): Promise<Row[]> {
  const { data } = await lab.get<{ data?: { result?: Stream[] } }>('/loki/api/v1/query_range', {
    query: { query, ...more },
    timeout: '30s',
  });
  return (data?.result ?? [])
    .flatMap(({ stream, values }) =>
      values.map(([at, text]) => ({ at, text, from: stream.container_name ?? stream.container ?? stream.pod ?? '' })),
    )
    .sort((a, b) => (BigInt(a.at) < BigInt(b.at) ? -1 : 1));
}

export async function* readLogs(lab: Any, { item, query }: { item: Item; query: LogQuery }): AsyncGenerator<LogLine> {
  const choice = (await readChoices(lab)).get(item.id);
  if (!choice) throw new Error('Loki has no logs of this app from the last day');
  const text = queryOf(choice, query.search);
  const named = choice.values.length > 1;
  const lineOf = ({ at, text: line, from }: Row): LogLine => ({
    time: Number(BigInt(at) / 1_000_000n),
    text: line,
    ...(named && from && { from: from.replace(/^\//, '') }),
  });
  const end = query.until ?? Date.now();
  const before = await ask(lab, text, {
    limit: Math.min(MOST, query.lines ?? LINES),
    direction: 'backward',
    start: nano(query.since ?? end - LOOKED),
    end: nano(end),
  });
  yield* before.map(lineOf);
  if (!query.follow) return;
  let from = before.length > 0 ? next(before.at(-1)!.at) : nano(end);
  while (!lab.signal.aborted) {
    await lab.sleep(PAUSE);
    const rows = await ask(lab, text, {
      limit: MOST,
      direction: 'forward',
      start: from,
      end: nano(Date.now() + HOUR),
    });
    if (rows.length > 0) from = next(rows.at(-1)!.at);
    yield* rows.map(lineOf);
  }
}
