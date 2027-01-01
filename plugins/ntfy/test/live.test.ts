import { expect, it } from 'vitest';
import { openLive } from '../../_notify/test/live.ts';
import { down, many, over, several } from '../../_notify/test/messages.ts';

const address = process.env.NTFY_URL;
const folder = new URL('..', import.meta.url);

it.skipIf(!address)('sends to a real server', async () => {
  const topic = `home-${Date.now()}`;
  await using ntfy = await openLive(folder, { address: address!, topic });
  expect(await ntfy.test()).toMatchObject({ name: 'ntfy' });
  for (const message of [down, several, many, over]) await ntfy.send(message);
  const answer = await fetch(`${address}/${topic}/json?poll=1`);
  const got = (await answer.text())
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  expect(got).toMatchObject([
    { title: down.title, message: down.text, priority: 4, tags: ['rotating_light'], click: down.link },
    { title: '2 new issues', priority: 4 },
    { title: '30 new issues' },
    { title: over.title, priority: 2, sequence_id: 'issue-1' },
  ]);
  expect(got[2].attachment).toBeUndefined();
  expect(got[2].message).toMatch(/\d+ more$/);
});
it.skipIf(!address)('tells what is wrong', async () => {
  await using wrong = await openLive(folder, {
    address: address!,
    topic: 'home',
    token: 'tk_wrongwrongwrongwrongwrongwron',
  });
  await expect(wrong.test()).rejects.toThrow('The access token is wrong');
  await using odd = await openLive(folder, { address: address!, topic: 'not a topic' });
  await expect(odd.test()).rejects.toThrow('A topic has up to 64');
});
