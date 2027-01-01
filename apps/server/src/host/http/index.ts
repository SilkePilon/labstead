import type { RawJson, Value } from '@labstead/sandbox';
import type { RequestOptions } from '@labstead/sdk';
import { HostError } from '@labstead/sdk/runtime';
import { Inflow, tight } from '../streams/inflow.ts';
import type { Work } from '../work.ts';
import { EventReader } from './events.ts';
import { Exchange, methodOf, type Reply } from './exchange.ts';
import { collect, isFine, readText, readValue, refusal } from './read.ts';

const USUAL_MS = 30_000;
const SMALL = 256 * 1024;

async function request<T>(
  work: Work,
  path: string,
  options: RequestOptions,
  finish: (reply: Reply) => Promise<T>,
): Promise<T> {
  const time = work.within(options.timeout, USUAL_MS);
  const leave: (() => void)[] = [];
  try {
    leave.push(await work.allowance.requests.enter(time.signal), await work.state.gate.enter(time.signal));
    return await finish(await new Exchange(work).send(path, options, time.signal));
  } catch (error) {
    if (time.signal.aborted && !work.signal.aborted) throw new HostError('timeout');
    throw error;
  } finally {
    for (const go of leave.reverse()) go();
    time.clear();
  }
}

const isSmall = ({ status, headers }: Reply, method: string) =>
  method === 'HEAD' || status === 204 || status === 304 || Number(headers['content-length'] ?? Number.NaN) <= SMALL;

function streamOf<T>(work: Work, { body, url }: Reply, change: (chunk: Buffer) => T[], last?: () => T[]): Inflow<T> {
  try {
    const release = work.allowance.hold('stream');
    const close = () => {
      release();
      body.destroy();
    };
    return new Inflow<T>(body, { allowance: work.allowance, where: url.host, change, last, close });
  } catch (error) {
    body.destroy();
    throw error;
  }
}

export const fetchJson = (work: Work, path: string, options: RequestOptions): Promise<Value | RawJson> =>
  request(work, path, options, async (reply) => {
    if (isFine(reply.status, options.ok)) return readValue(reply, work);
    throw refusal(reply.status, await readText(reply, work), reply.url.host);
  });

export const fetchRaw = (work: Work, path: string, options: RequestOptions): Promise<Value> =>
  request(work, path, options, async (reply) => {
    const { redactor } = work;
    const head = {
      status: reply.status,
      ok: isFine(reply.status, options.ok),
      url: redactor.text(reply.url.href),
      headers: Object.fromEntries(Object.entries(reply.headers).map(([name, value]) => [name, redactor.text(value)])),
    };
    if (isSmall(reply, methodOf(options)))
      return { ...head, body: tight(redactor.bytes(await collect(reply, work.allowance))) };
    const clean = redactor.stream();
    const filled = (bytes: Buffer) => (bytes.length > 0 ? [tight(bytes)] : []);
    const body = streamOf(
      work,
      reply,
      (chunk) => filled(clean.change(chunk)),
      () => filled(clean.rest()),
    );
    return { ...head, body };
  });

export const openEvents = (work: Work, path: string, options: RequestOptions): Promise<Value> => {
  const asked = {
    ...options,
    headers: { accept: 'text/event-stream', 'cache-control': 'no-cache', ...options.headers },
  };
  return request(work, path, asked, async (reply) => {
    if (!isFine(reply.status, options.ok)) throw refusal(reply.status, await readText(reply, work), reply.url.host);
    const reader = new EventReader();
    const clean = work.redactor.stream();
    return streamOf(work, reply, (chunk) => reader.read(clean.change(chunk)));
  });
};
