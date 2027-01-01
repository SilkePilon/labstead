import { createSocket } from 'node:dgram';
import type { Value } from '@labstead/sandbox';
import { type HostError, milliseconds } from '@labstead/sdk/runtime';
import { asFault, stopReason } from '../faults.ts';
import { tight } from '../streams/inflow.ts';
import { asBytes } from '../streams/pump.ts';
import type { Work } from '../work.ts';
import { showPlace } from './addresses.ts';
import { resolvePlace } from './dial.ts';

const WAIT = '2s';
const MOST_REPLIES = 1000;
const isShared = (address: string) =>
  /\.255$/.test(address) || /^(22[4-9]|23\d)\./.test(address) || /^ff/i.test(address);

export async function sendUdp(
  work: Work,
  address: string,
  message: string | Uint8Array,
  { timeout = WAIT, replies = 1 }: { timeout?: string; replies?: number },
): Promise<Value> {
  const place = work.place(address);
  const where = showPlace(place.host, place.port);
  const release = work.allowance.hold('socket');
  try {
    const target = await resolvePlace(place);
    const shared = isShared(target.address);
    const data = asBytes(work.vault.fillBytes(message));
    return await new Promise<Uint8Array[]>((resolve, reject) => {
      const socket = createSocket(target.family === 6 ? 'udp6' : 'udp4');
      const got: Uint8Array[] = [];
      const finish = (error?: HostError) => {
        clearTimeout(timer);
        work.signal.removeEventListener('abort', stop);
        socket.close();
        if (error) reject(error);
        else resolve(got);
      };
      const stop = () => finish(stopReason(work.signal));
      const timer = setTimeout(() => finish(), milliseconds(timeout));
      const sent = (error: Error | null) => {
        if (error) finish(asFault(error, where));
        else if (replies < 1) finish();
      };
      socket.on('message', (reply) => {
        got.push(tight(reply));
        if (got.length >= Math.min(replies, MOST_REPLIES)) finish();
      });
      socket.on('error', (error) => finish(asFault(error, where)));
      work.signal.addEventListener('abort', stop, { once: true });
      if (shared) {
        socket.bind(0, () => {
          socket.setBroadcast(target.family === 4);
          socket.send(data, place.port, target.address, sent);
        });
      } else socket.connect(place.port, target.address, () => socket.send(data, sent));
    });
  } finally {
    release();
  }
}
