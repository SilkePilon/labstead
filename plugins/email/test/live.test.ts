import { expect, it } from 'vitest';
import { openLive } from '../../_notify/test/live.ts';
import { down, over, several } from '../../_notify/test/messages.ts';

const { MAIL_SERVER: server, MAIL_USER: user, MAIL_PASSWORD: password, MAIL_TO: to, MAILPIT_URL: box } = process.env;
const folder = new URL('..', import.meta.url);
const read = async (path: string): Promise<any> => (await fetch(`${box}/api/v1/${path}`)).json();
const fields = {
  server: server!,
  user: user!,
  password: password!,
  to: to!,
  from: process.env.MAIL_FROM ?? 'Home <home@home.example>',
};

it.skipIf(!server || !box)('sends to a real server', async () => {
  await fetch(`${box}/api/v1/messages`, { method: 'DELETE' });
  await using email = await openLive(folder, { ...fields, to: `${to}, sam@home.example` });
  expect(await email.test()).toEqual({ name: 'Email', about: 'Sends to 2 addresses' });
  const title = 'Größe of 写真 is 91% full, which is a long subject line that has to be folded';
  for (const message of [{ ...down, title }, several, over]) await email.send(message);
  const { messages } = await read('messages');
  expect(messages.map(({ Subject }: { Subject: string }) => Subject).reverse()).toEqual([
    title,
    several.title,
    over.title,
  ]);
  const first = await read(`message/${messages[2].ID}`);
  expect(first.Text).toContain(down.text);
  expect(first.HTML).toContain('Exit &lt;1&gt; &amp; out of memory');
  expect(first.To).toHaveLength(2);
  const headers = await read(`message/${messages[0].ID}/headers`);
  expect(headers.References).toEqual(['<issue-1.issue@home.example>']);
  expect(Math.abs(Date.parse(headers.Date[0]) - Date.now())).toBeLessThan(60_000);
});
it.skipIf(!server)(
  'signs in and tells what is wrong',
  async () => {
    await using good = await openLive(folder, fields);
    expect(await good.test()).toMatchObject({ name: 'Email' });
    await good.send(down);
    await using wrong = await openLive(folder, { ...fields, password: 'not-the-password' });
    await expect(wrong.test()).rejects.toMatchObject({ code: 'login', message: 'The user name or password is wrong' });
  },
  30_000,
);
