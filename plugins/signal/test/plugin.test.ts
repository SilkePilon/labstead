import { openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { down, over, several } from '../../_notify/test/messages.ts';

const open = (answers: Record<string, unknown> = {}, fields = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    fields: { address: 'http://192.0.2.10:8080', recipients: '+31 6 0000 0002'.replaceAll(' ', ''), ...fields },
    answers: {
      'GET /v1/about': { version: '0.95', build: 2, mode: 'native', versions: ['v1', 'v2'], capabilities: {} },
      'GET /v1/accounts': ['+31600000001'],
      'POST /v2/send': reply(201, { timestamp: '1798790000000' }),
      ...answers,
    },
  });

it('sends to numbers and groups and changes the message', async () => {
  await using plugin = await open(
    {},
    { recipients: '+31 (0)600, group.abc=, +31600000001'.replace(' (0)600', '600000002') },
  );
  expect(await plugin.test()).toEqual({ name: 'Signal', version: '0.95' });
  for (const message of [down, over, several]) await plugin.call('notifier.send', message);
  expect(plugin.changes.map(({ body }) => body)).toMatchObject([
    {
      number: '+31600000001',
      recipients: ['+31600000002', 'group.abc=', '+31600000001'],
      notify_self: true,
      text_mode: 'normal',
      message: `🔴 my_app is down\n${down.text}\n${down.link}`,
    },
    { edit_timestamp: 1798790000000, message: expect.stringContaining('🟢 my_app is running again') },
    { message: expect.stringContaining('2 new issues\n🔴 my_app is down.') },
  ]);
});
it('tells what is missing', async () => {
  await using none = await open({ 'GET /v1/accounts': [] });
  await expect(none.test()).rejects.toThrow('No Signal account is linked yet');
  await using two = await open({ 'GET /v1/accounts': [{ number: '+1' }, { number: '+2' }] });
  await expect(two.test()).rejects.toThrow('Several accounts are linked');
  await using other = await open({}, { number: '+319' });
  await expect(other.test()).rejects.toThrow('+319 is not linked');
  await using refused = await open({ 'POST /v2/send': reply(400, { error: 'Unregistered user' }) });
  await expect(refused.call('notifier.send', down)).rejects.toThrow('Unregistered user');
});
