import type { Value } from '@labstead/sandbox';
import { Inflow, tight } from '../streams/inflow.ts';
import { asBytes, pump } from '../streams/pump.ts';
import type { Work } from '../work.ts';
import { showPlace } from './addresses.ts';
import { openTls } from './dial.ts';
import { Wire } from './wire.ts';

const OPEN_MS = 10_000;

const asksForTls = (part: unknown) =>
  typeof part === 'object' && part !== null && (part as { secure?: unknown }).secure === true;

export async function openTcp(
  work: Work,
  address: string,
  { tls = false, timeout }: { tls?: boolean; timeout?: string },
  outgoing: AsyncIterable<unknown>,
): Promise<Value> {
  const place = work.place(address);
  const release = work.allowance.hold('socket');
  const time = work.within(timeout, OPEN_MS);
  const { trust, link } = work.state;
  const secured = { trust, link: link.id, anyCertificate: link.anyCertificate };
  try {
    const plain = await work.state.dial(place, time.signal);
    const socket = tls
      ? await openTls(plain, place, secured, time.signal)
      : new Wire(plain, (raw) => openTls(raw, place, secured, work.signal));
    void pump(outgoing, socket, async (part) => {
      if (!asksForTls(part)) return work.vault.fillLine(asBytes(part));
      if (socket instanceof Wire) await socket.secure();
      return undefined;
    });
    return new Inflow<Uint8Array>(socket, {
      allowance: work.allowance,
      where: showPlace(place.host, place.port),
      change: (chunk) => [tight(work.redactor.bytes(chunk))],
      close: () => {
        release();
        socket.destroy();
      },
    });
  } catch (error) {
    release();
    throw error;
  } finally {
    time.clear();
  }
}
