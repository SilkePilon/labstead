import type { Json, Message, MessagePart } from '@labstead/sdk';
import { type Any, partsOf } from './message.ts';

const KEY = 'sent';
const MOST = 100;
type Sent = Record<string, { ref: Json; at: number }>;

export interface Way {
  send(message: Message): Promise<Json | undefined>;
  edit(ref: Json, part: MessagePart): Promise<unknown>;
}

const newest = (sent: Sent): Sent =>
  Object.fromEntries(
    Object.entries(sent)
      .sort(([, one], [, other]) => other.at - one.at)
      .slice(0, MOST),
  );

export async function deliver(lab: Any, message: Message, { send, edit }: Way): Promise<void> {
  const sent = { ...(await lab.keep.get<Sent>(KEY)) };
  const before = JSON.stringify(sent);
  let edited = 0;
  const parts = partsOf(message);
  for (const part of parts) {
    const known = part.tone === 'ok' && part.id ? sent[part.id] : undefined;
    if (!known) continue;
    delete sent[part.id!];
    const done = await edit(known.ref, part).then(
      () => true,
      () => false,
    );
    if (done) edited++;
  }
  if (edited < parts.length) {
    const ref = await send(message);
    if (ref !== undefined && message.id && message.tone !== 'ok') sent[message.id] = { ref, at: Date.now() };
  }
  if (JSON.stringify(sent) !== before) await lab.keep.set(KEY, newest(sent));
}
