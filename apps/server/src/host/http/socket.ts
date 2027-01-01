import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { HostError } from '@labstead/sdk/runtime';
import type { RawData, WebSocket } from 'ws';
import { asFault } from '../faults.ts';
import { tight } from '../streams/inflow.ts';
import { Mailbox } from '../streams/mailbox.ts';
import type { Work } from '../work.ts';
import { openRoute } from './agent.ts';
import { Exchange, whereIs } from './exchange.ts';
import { refusal } from './read.ts';

interface SocketOptions {
  protocols?: string[];
  headers?: Record<string, string>;
}
type Refused = { status: number; text: string };

const OPEN_MS = 15_000;
const LARGEST_MESSAGE = 16 * 2 ** 20;
const calmCodes = [1000, 1001, 1005];

const toBuffer = (data: RawData): Buffer => {
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.isBuffer(data) ? data : Buffer.from(data);
};

async function readStart(message: IncomingMessage): Promise<string> {
  let text = '';
  try {
    for await (const chunk of message) {
      text += chunk;
      if (text.length > 4000) break;
    }
  } catch {}
  return text;
}

function opened(socket: WebSocket, where: string): Promise<Refused | undefined> {
  return new Promise((resolve, reject) => {
    let refused = false;
    socket.on('open', () => {
      socket.pause();
      resolve(undefined);
    });
    socket.on('error', (error) => {
      if (!refused) reject(asFault(error, where));
    });
    socket.on('unexpected-response', (request, response) => {
      refused = true;
      void readStart(response).then((text) => {
        request.destroy();
        resolve({ status: response.statusCode ?? 0, text });
      });
    });
  });
}

export async function openWebSocket(work: Work, path: string, options: SocketOptions) {
  const { WebSocket } = await import('ws');
  const exchange = new Exchange(work);
  const target = await exchange.find(path);
  const time = work.within(undefined, OPEN_MS);
  const where = whereIs(target);
  try {
    for (let round = 1; ; round++) {
      const session = await exchange.session(target, time.signal);
      const url = exchange.address(target, session);
      const headers = {
        host: url.host,
        'user-agent': 'Labstead',
        ...(await exchange.headers(target, options.headers, session)),
      };
      const agent = { ...work.state.opening, signal: work.signal };
      const socket = new WebSocket(`ws://${url.host}${url.pathname}${url.search}`, options.protocols ?? [], {
        headers,
        perMessageDeflate: false,
        maxPayload: LARGEST_MESSAGE,
        createConnection: (_options: unknown, done: (error: Error | null, stream?: Duplex) => void) => {
          openRoute(target.route, agent, time.signal).then((stream) => done(null, stream), done);
        },
      } as ConstructorParameters<typeof WebSocket>[2]);
      const stop = () => socket.terminate();
      time.signal.addEventListener('abort', stop, { once: true });
      const refused = await opened(socket, where).finally(() => time.signal.removeEventListener('abort', stop));
      if (!refused) return { socket, where };
      const again =
        round === 1 && session && [401, 403].includes(refused.status) && work.state.session.refused(session);
      if (!again) throw refusal(refused.status, work.redactor.text(refused.text), where);
    }
  } catch (error) {
    if (time.signal.aborted && !work.signal.aborted) throw new HostError('timeout', `${where}: no answer in time`);
    throw error;
  } finally {
    time.clear();
  }
}

async function forward(source: AsyncIterable<unknown>, socket: WebSocket, work: Work): Promise<void> {
  const reading = source[Symbol.asyncIterator]();
  socket.on('close', () => void reading.return?.());
  try {
    for (;;) {
      const step = await reading.next();
      if (step.done) break;
      const data = work.vault.fillBytes(step.value as string | Uint8Array);
      await new Promise<void>((sent) => socket.send(data, () => sent()));
    }
    socket.close(1000);
  } catch {
    socket.terminate();
  }
}

export async function openSocket(work: Work, path: string, options: SocketOptions, outgoing: AsyncIterable<unknown>) {
  const release = work.allowance.hold('socket');
  try {
    const { socket, where } = await openWebSocket(work, path, options);
    const box = new Mailbox<string | Uint8Array>({
      signal: work.allowance.signal,
      full: () => socket.pause(),
      empty: () => socket.resume(),
      close: () => {
        release();
        socket.close(1000);
        setTimeout(() => socket.terminate(), 2000).unref();
      },
    });
    socket.on('message', (raw, binary) => {
      const data = toBuffer(raw);
      const late = work.allowance.spend(data.length);
      if (late) {
        socket.pause();
        late.then(() => socket.resume()).catch(() => {});
      }
      box.put(binary ? tight(data) : work.redactor.text(data.toString()));
    });
    socket.on('close', (code, reason) => {
      if (calmCodes.includes(code)) box.end();
      else
        box.end(
          new HostError('connect', `${where}: the connection was closed (${reason.toString().slice(0, 200) || code})`),
        );
    });
    socket.resume();
    void forward(outgoing, socket, work);
    return box;
  } catch (error) {
    release();
    throw error;
  }
}
