import { type IncomingMessage, request as open } from 'node:http';
import type { Duplex, Readable } from 'node:stream';
import type { RequestOptions } from '@labstead/sdk';
import { asFault } from '../faults.ts';
import { LARGEST_ANSWER } from '../limits.ts';
import { Inflow, tight } from '../streams/inflow.ts';
import { asBytes, pump } from '../streams/pump.ts';
import type { Work } from '../work.ts';
import type { RoutedOptions } from './agent.ts';
import { Exchange, methodOf, whereIs } from './exchange.ts';
import { addQuery, buildBody } from './message.ts';
import { isFine, readText, refusal } from './read.ts';

const USUAL_MS = 30_000;

interface Raw {
  from: Readable;
  to: Duplex;
}

export async function openUpgrade(work: Work, path: string, options: RequestOptions, outgoing: AsyncIterable<unknown>) {
  const release = work.allowance.hold('socket');
  const time = work.within(options.timeout, USUAL_MS);
  try {
    const exchange = new Exchange(work);
    const target = await exchange.find(path);
    addQuery(target.url, options.query, work.vault);
    const where = whereIs(target);
    const session = await exchange.session(target, time.signal);
    const url = exchange.address(target, session);
    const own = await exchange.headers(target, options.headers, session);
    const body = buildBody(options, own, work.vault);
    const asked: RoutedOptions = {
      agent: work.state.fresh,
      route: target.route,
      host: target.route.host,
      port: target.route.port,
      path: `${url.pathname}${url.search}`,
      method: methodOf(options),
      setHost: false,
      signal: time.signal,
      headers: {
        host: url.host,
        'user-agent': 'Labstead',
        connection: 'Upgrade',
        upgrade: 'tcp',
        ...(body?.type ? { 'content-type': body.type } : {}),
        ...own,
        'content-length': `${body?.data.byteLength ?? 0}`,
      },
    };
    const raw = await new Promise<Raw>((resolve, reject) => {
      const answered = (message: IncomingMessage) => {
        if (isFine(message.statusCode ?? 0, options.ok)) return resolve({ from: message, to: message.socket });
        const reply = { status: message.statusCode ?? 0, headers: {}, url, body: message };
        void readText(reply, work).then(
          (text) => reject(refusal(reply.status, text.slice(0, LARGEST_ANSWER), where)),
          reject,
        );
      };
      open(asked)
        .on('upgrade', (_message, socket, head) => {
          if (head.length > 0) socket.unshift(head);
          resolve({ from: socket, to: socket });
        })
        .on('response', answered)
        .on('error', (error) => reject(asFault(error, where)))
        .end(body?.data);
    });
    raw.to.on('error', () => {});
    void pump(outgoing, raw.to, (part) => work.vault.fillBytes(asBytes(part)) as Uint8Array);
    return new Inflow<Uint8Array>(raw.from, {
      allowance: work.allowance,
      where,
      change: (chunk) => [tight(work.redactor.bytes(chunk))],
      close: () => {
        release();
        raw.to.destroy();
      },
    });
  } catch (error) {
    release();
    throw error;
  } finally {
    time.clear();
  }
}
