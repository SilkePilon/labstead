import type { Message } from '@labstead/sdk';
import { expect, it } from 'vitest';
import { deliver } from '../deliver.ts';
import { type Any, cutBytes, fitParts } from '../message.ts';
import { down, over, several, warning } from './messages.ts';

const open = (fails = false) => {
  const kept = new Map<string, unknown>();
  const keep = {
    get: async (key: string) => kept.get(key),
    set: async (key: string, value: unknown) => kept.set(key, value),
  };
  const did: string[] = [];
  const way = {
    send: async ({ title }: Message) => `ref ${did.push(`send ${title}`)}`,
    edit: async (ref: unknown, { title }: { title: string }) => {
      if (fails) throw new Error('The message was deleted');
      did.push(`edit ${ref} ${title}`);
    },
  };
  return { did, tell: (message: Message) => deliver({ keep } as unknown as Any, message, way) };
};

it('changes the old message when the issue is over', async () => {
  const { did, tell } = open();
  await tell(down);
  await tell(over);
  await tell(over);
  expect(did).toEqual([`send ${down.title}`, `edit ref 1 ${over.title}`, `send ${over.title}`]);
});
it('sends a new message when the old one is gone or had more issues', async () => {
  const broken = open(true);
  await broken.tell(down);
  await broken.tell(over);
  expect(broken.did).toEqual([`send ${down.title}`, `send ${over.title}`]);
  const { did, tell } = open();
  await tell(several);
  await tell(over);
  expect(did).toEqual([`send ${several.title}`, `send ${over.title}`]);
});
it('changes each message when several end together', async () => {
  const { did, tell } = open();
  await tell(down);
  await tell(warning);
  await tell({ title: '2 issues resolved', text: '', tone: 'ok', parts: [over, { ...over, id: warning.id! }] });
  expect(did.slice(2)).toEqual([`edit ref 1 ${over.title}`, `edit ref 2 ${over.title}`]);
});
it('fits text into the limits of a service', () => {
  expect(new TextEncoder().encode(cutBytes('é'.repeat(100), 50)).length).toBeLessThanOrEqual(50);
  expect(fitParts(['a'.repeat(20), 'b'.repeat(20), 'c'.repeat(20)], (text) => text, { most: 60 })).toBe(
    `${'a'.repeat(20)}\n${'b'.repeat(20)}\n1 more`,
  );
});
