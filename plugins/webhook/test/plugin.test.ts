import { openPlugin, reply } from '@labstead/kit/test';
import { markSecret } from '@labstead/sdk/runtime';
import { expect, it } from 'vitest';
import { down, several } from '../../_notify/test/messages.ts';

const webhook = markSecret('webhook');
const open = (fields = {}, answer: unknown = reply(204)) =>
  openPlugin(new URL('..', import.meta.url), {
    fields: { webhook: 'https://n8n.example.com/webhook/1', method: 'POST', ...fields },
    answers: Object.fromEntries(['HEAD', 'GET', 'POST', 'PUT'].map((method) => [`${method} ${webhook}`, answer])),
  });
const quoted = { ...down, title: 'The "nas" is down' };

it('sends everything as JSON without a body', async () => {
  await using plugin = await open();
  await plugin.test();
  await plugin.call('notifier.send', several);
  expect(plugin.changes[0]!.body).toMatchObject({
    title: '2 new issues',
    tone: 'bad',
    parts: [{ id: 'issue-1', title: 'my_app is down' }, { id: 'issue-2' }],
  });
});
it('fills in a body of JSON, a form and text', async () => {
  await using json = await open({
    method: 'PUT',
    body: '{"message": {"text": "{title}: {text}"}, "other": "{unknown}"}',
  });
  await json.call('notifier.send', quoted);
  expect(json.changes[0]).toMatchObject({
    method: 'PUT',
    body: { message: { text: `The "nas" is down: ${down.text}` }, other: '{unknown}' },
  });
  await using form = await open({ body: 'title={title}&tone={tone}' });
  await form.call('notifier.send', quoted);
  expect(form.changes[0]).toMatchObject({
    body: 'title=The%20%22nas%22%20is%20down&tone=bad',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  });
  await using text = await open({ body: '{title}\n{link}' });
  await text.call('notifier.send', down);
  expect(text.changes[0]!.body).toBe(`${down.title}\n${down.link}`);
});
it('sends as a query with GET, and with an Authorization header', async () => {
  await using plugin = await open({ method: 'GET', authorization: 'Bearer abc' });
  await plugin.call('notifier.send', down);
  expect(plugin.sent.at(-1)).toMatchObject({
    query: { title: down.title, tone: 'bad' },
    headers: { Authorization: markSecret('authorization') },
  });
});
it('refuses a broken body and tells the answer', async () => {
  await using broken = await open({ body: '{"message": {title}' });
  await expect(broken.test()).rejects.toThrow('it is not valid');
  await using refused = await open({}, reply(500, 'Workflow failed'));
  await expect(refused.call('notifier.send', down)).rejects.toMatchObject({ code: 'service' });
});
