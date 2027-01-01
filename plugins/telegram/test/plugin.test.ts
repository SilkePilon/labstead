import { openPlugin, reply, series } from '@labstead/kit/test';
import { markSecret } from '@labstead/sdk/runtime';
import { expect, it } from 'vitest';
import { down, many, over, several } from '../../_notify/test/messages.ts';

const at = (method: string) => `POST https://api.telegram.org/bot${markSecret('token')}/${method}`;
const ok = (result: unknown) => ({ ok: true, result });
const no = (status: number, description: string, parameters?: object) =>
  reply(status, { ok: false, error_code: status, description, parameters });
const chat = { id: 42, type: 'private', first_name: 'Alex' };
const open = (answers: Record<string, unknown> = {}, fields = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    fields: { token: '1:abc', ...fields },
    answers: {
      [at('getMe')]: ok({ id: 1, username: 'home_bot' }),
      [at('getUpdates')]: ok([{ update_id: 1, message: { chat } }]),
      [at('sendMessage')]: ok({ message_id: 7, chat }),
      [at('editMessageText')]: ok({}),
      ...answers,
    },
  });

it('finds the chat by itself, sends and changes the message', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'Telegram', about: '@home_bot sends to Alex' });
  plugin.answer(at('getUpdates'), ok([]));
  await plugin.call('notifier.send', down);
  await plugin.call('notifier.send', over);
  const sent = plugin.sent.filter(({ path }) => /sendMessage|editMessage/.test(path!)).map(({ body }) => body);
  expect(sent).toMatchObject([
    {
      chat_id: 42,
      text: '🔴 <b>my_app is down</b>\nExit &lt;1&gt; &amp; out of memory',
      parse_mode: 'HTML',
      disable_notification: false,
      reply_markup: { inline_keyboard: [[{ text: 'Open details', url: down.link }]] },
    },
    { chat_id: 42, message_id: 7, text: '🟢 <b>my_app is running again</b>\nLasted 5 minutes' },
  ]);
});
it('asks to write to the bot first, and explains a wrong key and chat', async () => {
  await using silent = await open({ [at('getUpdates')]: ok([]) });
  await expect(silent.test()).rejects.toThrow('Open t.me/home_bot, select Start and connect again');
  await using busy = await open({ [at('getUpdates')]: no(409, 'Conflict') });
  await expect(busy.test()).rejects.toThrow('Enter the chat ID');
  await using wrong = await open({ [at('getMe')]: no(401, 'Unauthorized') });
  await expect(wrong.test()).rejects.toMatchObject({ code: 'login' });
  await using lost = await open({ [at('getChat')]: no(400, 'Bad Request: chat not found') }, { chat: '-5' });
  await expect(lost.test()).rejects.toThrow('Chat -5 was not found');
});
it('handles limits, moved groups and links that Telegram refuses', async () => {
  await using plugin = await open({
    [at('sendMessage')]: series(
      no(429, 'Too Many Requests', { retry_after: 0 }),
      no(400, 'Bad Request: group chat was upgraded', { migrate_to_chat_id: -1001 }),
      no(400, 'Bad Request: inline keyboard button URL is invalid'),
      ok({ message_id: 7, chat }),
    ),
  });
  await plugin.test();
  await plugin.call('notifier.send', several);
  const last = plugin.sent.at(-1)!.body as { chat_id: number; text: string; reply_markup?: object };
  expect(last.chat_id).toBe(-1001);
  expect(last.reply_markup).toBeUndefined();
  expect(last.text).toContain('https://home.example/#home/needs');
  await plugin.call('notifier.send', many);
  const { text } = plugin.sent.at(-1)!.body as { text: string };
  expect(text.length).toBeLessThan(4096);
  expect(text).toMatch(/\d+ more$/);
  plugin.answer(at('sendMessage'), no(403, 'Forbidden: bot was blocked by the user'));
  await expect(plugin.call('notifier.send', down)).rejects.toThrow('The bot is blocked');
});
