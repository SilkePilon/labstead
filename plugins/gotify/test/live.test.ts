import { expect, it } from 'vitest';
import { openLive } from '../../_notify/test/live.ts';
import { down, over, several } from '../../_notify/test/messages.ts';

const address = process.env.GOTIFY_URL;
const headers = {
  authorization: `Basic ${Buffer.from(`admin:${process.env.GOTIFY_PASSWORD}`).toString('base64')}`,
  'content-type': 'application/json',
};
const ask = async (path: string, body?: object): Promise<any> =>
  (
    await fetch(`${address}${path}`, { method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body) })
  ).json();
const folder = new URL('..', import.meta.url);

it.skipIf(!address)('sends to a real server', async () => {
  const { id, token } = await ask('/application', { name: 'Home' });
  await using gotify = await openLive(folder, { address: address!, token });
  expect(await gotify.test()).toMatchObject({ name: 'Gotify', version: expect.stringMatching(/^\d/) });
  for (const message of [down, several, over]) await gotify.send(message);
  const { messages } = await ask(`/application/${id}/message`);
  expect(messages.reverse()).toMatchObject([
    { title: down.title, priority: 8, extras: { 'client::notification': { click: { url: down.link } } } },
    { title: '2 new issues' },
    { title: over.title, priority: 0 },
  ]);
  expect(messages[1].message).toContain('- **my\\_app is down**');
});
it.skipIf(!address)('tells what is wrong', async () => {
  const { token } = await ask('/client', { name: 'Phone' });
  await using client = await openLive(folder, { address: address!, token });
  await expect(client.test()).rejects.toThrow('This is the token of a client');
  await using wrong = await openLive(folder, { address: address!, token: 'A-wrong-token' });
  await expect(wrong.test()).rejects.toThrow('The app token is wrong');
});
