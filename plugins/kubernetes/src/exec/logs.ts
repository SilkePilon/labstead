import type { LogLine, LogQuery } from '@labstead/sdk';
import { type AnyLab, explain, statusOf } from '../api/client.ts';
import { pathOf, resources } from '../api/resources.ts';
import type { Container, Pod } from '../live/types.ts';
import { groupFor, podFor, type Target } from '../target.ts';

interface Stream {
  pod: Pod;
  container: Container;
}
const NOT_LOG = 'unable to retrieve container logs for ';
const LINES = 500;
const STREAMS = 24;
const stamp = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)) ?(.*)$/;
// biome-ignore lint/suspicious/noControlCharactersInRegex: terminal colors start with this character
const colors = /\u001b\[[0-9;]*m/g;

async function streamsFor(lab: AnyLab, item: Target): Promise<Stream[]> {
  if (item.kind === 'part') {
    const { pod, container } = await podFor(lab, item);
    return [...pod.containers, ...pod.inits]
      .filter(({ name }) => name === container)
      .map((one) => ({ pod, container: one }));
  }
  const { group } = await groupFor(lab, item);
  const pods = group.units
    .flatMap(({ pods: list }) => list)
    .sort((a, b) => Number(b.ready) - Number(a.ready) || (b.created ?? 0) - (a.created ?? 0));
  return pods.flatMap((pod) =>
    [
      ...pod.containers,
      ...pod.inits.filter(({ state, exit }) => state === 'running' || (state === 'ended' && exit !== 0)),
    ].map((container) => ({ pod, container })),
  );
}

const nameOf = ({ pod, container }: Stream) =>
  pod.containers.length + pod.inits.length > 1 ? `${pod.name}/${container.name}` : pod.name;

const parse = (line: string, from: string): LogLine => {
  const [, time, text] = stamp.exec(line) ?? [];
  const at = time ? Date.parse(time) : Number.NaN;
  return { ...(Number.isFinite(at) ? { time: at } : {}), text: (text ?? line).replace(colors, ''), from };
};

const wanted = ({ search, until }: LogQuery) => {
  const text = search?.toLowerCase();
  return (line: LogLine) =>
    (!text || line.text.toLowerCase().includes(text)) &&
    (until === undefined || line.time === undefined || line.time <= until);
};

async function* lines(
  lab: AnyLab,
  stream: Stream,
  query: LogQuery,
  options: { follow?: boolean; previous?: boolean; tail?: number | undefined },
): AsyncGenerator<LogLine> {
  const { pod, container } = stream;
  const path = pathOf(resources.pods, pod.space, pod.name, 'log');
  const answer = await lab.fetch(path, {
    query: {
      container: container.name,
      timestamps: true,
      ...(options.follow ? { follow: true } : {}),
      ...(options.previous ? { previous: true } : {}),
      ...(query.since === undefined ? {} : { sinceTime: new Date(query.since).toISOString() }),
      ...(options.tail === undefined ? {} : { tailLines: options.tail }),
    },
    timeout: '20s',
  });
  if (!answer.ok) return;
  const from = nameOf(stream);
  for await (const line of answer.lines()) if (line !== '' && !line.startsWith(NOT_LOG)) yield parse(line, from);
}

async function past(lab: AnyLab, stream: Stream, query: LogQuery): Promise<LogLine[]> {
  const tail = query.search || query.until !== undefined ? undefined : (query.lines ?? LINES);
  const fits = wanted(query);
  const found: LogLine[] = [];
  const gather = async (previous: boolean) => {
    for await (const line of lines(lab, stream, query, { previous, tail })) {
      if (!fits(line)) continue;
      found.push(line);
      if (found.length > 2 * (query.lines ?? LINES)) found.splice(0, found.length - (query.lines ?? LINES));
    }
  };
  if (stream.container.restarts > 0) await gather(true).catch(() => {});
  if (stream.container.state !== 'waiting' || stream.container.restarts === 0) {
    await gather(false).catch((error) => {
      if (statusOf(error) !== 400 && statusOf(error) !== 404) throw explain(error);
    });
  }
  return found;
}

class Channel {
  #lines: LogLine[] = [];
  #wake: (() => void) | undefined;

  put(line: LogLine): void {
    this.#lines.push(line);
    if (this.#lines.length > 5000) this.#lines.splice(0, 1000);
    this.#wake?.();
  }
  async take(): Promise<LogLine[]> {
    if (this.#lines.length === 0) {
      await new Promise<void>((resolve) => {
        this.#wake = resolve;
      });
    }
    return this.#lines.splice(0);
  }
}

async function* follow(lab: AnyLab, item: Target, query: LogQuery, since: number): AsyncGenerator<LogLine> {
  const channel = new Channel();
  const open = new Map<string, number>();
  const last = new Map<string, number>();
  const fits = wanted(query);
  const attach = async (stream: Stream, key: string) => {
    try {
      const from = last.get(key) ?? since;
      for await (const line of lines(lab, stream, { ...query, since: from }, { follow: true })) {
        if (line.time !== undefined && line.time <= from) continue;
        if (line.time !== undefined) last.set(key, line.time);
        if (fits(line)) channel.put(line);
      }
    } finally {
      open.delete(key);
    }
  };
  const search = async () => {
    while (!lab.signal.aborted) {
      const streams = await streamsFor(lab, item).catch(() => []);
      for (const stream of streams.filter(({ container }) => container.state === 'running').slice(0, STREAMS)) {
        const key = `${stream.pod.id}/${stream.container.name}`;
        if (open.has(key)) continue;
        open.set(key, Date.now());
        void attach(stream, key).catch(() => {});
      }
      await lab.sleep(2000);
    }
  };
  void search().catch(() => {});
  while (!lab.signal.aborted) yield* await channel.take();
}

export const logs = {
  on: ['app', 'part'],
  async *read(lab: AnyLab, { item, query }: { item: Target; query: LogQuery }): AsyncGenerator<LogLine> {
    const startedAt = Date.now();
    const streams = (await streamsFor(lab, item)).slice(0, STREAMS);
    const found = (await Promise.all(streams.map((stream) => past(lab, stream, query)))).flat();
    found.sort((a, b) => (a.time ?? 0) - (b.time ?? 0));
    const shown = found.slice(-(query.lines ?? LINES));
    yield* shown;
    if (query.follow) yield* follow(lab, item, query, shown.at(-1)?.time ?? startedAt);
  },
};
