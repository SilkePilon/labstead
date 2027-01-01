import { definePlugin, HostError, type Message } from '@labstead/sdk';
import { deliver } from '../_notify/deliver.ts';
import { type Any, cut, escapeHtml, fitParts, isOver, marks, OPEN, partsOf } from '../_notify/message.ts';

const MOST = 4000;
const LONGEST_WAIT = 10;
interface Chat {
  id: number;
  type: string;
  title?: string;
  first_name?: string;
  username?: string;
}
interface Answer<T> {
  ok: boolean;
  result?: T;
  description?: string;
  error_code?: number;
  parameters?: { retry_after?: number; migrate_to_chat_id?: number };
}
type Update = Partial<Record<'message' | 'channel_post' | 'my_chat_member', { chat: Chat }>>;

const ask = async <T>(lab: Any, method: string, body: object = {}): Promise<Answer<T>> => {
  const answer = await lab.fetch(`https://api.telegram.org/bot${lab.secret('token')}/${method}`, {
    method: 'POST',
    json: body,
  });
  if (answer.status === 401 || answer.status === 404) throw new HostError('login', 'The bot token is wrong');
  return answer.json<Answer<T>>();
};
const need = <T>({ ok, result, description = 'Telegram refused the request', error_code: code }: Answer<T>): T => {
  if (ok) return result as T;
  if (code === 403) throw new HostError('denied', 'The bot is blocked or was removed from the chat');
  if (code === 429) throw new HostError('limit', 'Telegram allows no more messages for a moment');
  throw new HostError('input', description.replace(/^Bad Request: /, ''));
};

const nameOf = ({ title, first_name: first, username }: Chat) => title ?? first ?? username ?? 'the chat';
async function findChat(lab: Any, bot: { id: number; username: string }): Promise<Chat> {
  const own = lab.config.chat?.trim();
  if (own) {
    const chat = await ask<Chat>(lab, 'getChat', { chat_id: own });
    if (!chat.ok) throw new HostError('missing', `Chat ${own} was not found. Add the bot to it first`);
    return chat.result!;
  }
  const kept = await lab.keep.get<{ bot: number; chat: Chat }>('chat');
  if (kept?.bot === bot.id) return kept.chat;
  const updates = await ask<Update[]>(lab, 'getUpdates', { timeout: 0 });
  if (updates.error_code === 409)
    throw new HostError('input', 'Another program reads the messages of this bot. Enter the chat ID');
  const chats = need(updates).flatMap((update) => {
    const chat = (update.message ?? update.my_chat_member ?? update.channel_post)?.chat;
    return chat ? [chat] : [];
  });
  const chat = chats.at(-1);
  if (!chat) throw new HostError('missing', `Open t.me/${bot.username}, select Start and connect again`);
  await lab.keep.set('chat', { bot: bot.id, chat });
  return chat;
}
async function chatId(lab: Any): Promise<number> {
  const moved = await lab.keep.get<number>('moved');
  if (moved !== undefined) return moved;
  return (await findChat(lab, need(await ask<{ id: number; username: string }>(lab, 'getMe')))).id;
}

const bodyOf = (message: Message) => {
  const { title, text, tone, parts, link } = message;
  const head = `${marks[tone]} <b>${escapeHtml(cut(title, 250))}</b>`;
  const body = parts
    ? fitParts(
        partsOf(message),
        (part) =>
          `${marks[part.tone]} <b>${escapeHtml(part.title)}</b>${part.tone === 'ok' ? '' : `\n${escapeHtml(part.text)}`}`,
        { most: MOST - head.length },
      )
    : escapeHtml(cut(text, MOST / 2));
  return {
    text: parts ? `<b>${escapeHtml(title)}</b>\n\n${body}` : `${head}\n${body}`,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    ...(link && { reply_markup: { inline_keyboard: [[{ text: OPEN, url: link }]] } }),
  };
};
async function tell<T>(lab: Any, method: string, message: Message, more: Record<string, unknown>): Promise<T> {
  let body: Record<string, unknown> = { ...bodyOf(message), ...more };
  for (let round = 0; ; round++) {
    const answer = await ask<T>(lab, method, body);
    const { retry_after: wait, migrate_to_chat_id: moved } = answer.parameters ?? {};
    if (answer.ok || round >= 3) return need(answer);
    if (moved !== undefined) {
      await lab.keep.set('moved', moved);
      body = { ...body, chat_id: moved };
    } else if (wait !== undefined && wait <= LONGEST_WAIT) await lab.sleep(wait * 1000);
    else if (body.reply_markup && /BUTTON|URL/i.test(answer.description ?? '')) {
      const { reply_markup: _, ...rest } = body;
      body = { ...rest, text: `${rest.text}\n\n${escapeHtml(message.link ?? '')}` };
    } else return need(answer);
  }
}

export default definePlugin({
  id: 'telegram',
  name: 'Telegram',
  what: 'Messages in a chat',
  about: 'Sends alerts through an own Telegram bot, and changes the message when an issue is over.',
  group: 'Notifications',
  popular: 42,
  logo: 'telegram',
  reach: ['api.telegram.org'],
  connect: {
    fields: {
      token: { type: 'secret', label: 'Bot token', example: '123456:ABC-DEF…' },
      chat: {
        type: 'text',
        label: 'Chat ID',
        optional: true,
        what: 'Found by itself when the bot got a message. Only needed for another chat',
      },
    },
    guide: {
      get: 'Create bot',
      steps: [
        'Open *@BotFather* in Telegram and send */newbot*',
        'Choose a name and copy the token from the answer',
        'Open the new bot and select *Start*, or add it to a group and write there',
      ],
      access: 'Messages of this bot',
      open: { label: 'Open BotFather', url: 'https://t.me/BotFather' },
      docs: 'https://core.telegram.org/bots/features#creating-a-new-bot',
    },
    test: async (lab) => {
      const bot = need(await ask<{ id: number; username: string }>(lab, 'getMe'));
      await lab.keep.delete('moved');
      const chat = await findChat(lab, bot);
      return { name: 'Telegram', about: `@${bot.username} sends to ${nameOf(chat)}` };
    },
  },
  notifier: {
    send: async (lab, message) => {
      const chat = await chatId(lab);
      await deliver(lab, message, {
        send: async (next) => {
          const more = { chat_id: chat, disable_notification: isOver(next) };
          const { message_id: id, chat: where } = await tell<{ message_id: number; chat: Chat }>(
            lab,
            'sendMessage',
            next,
            more,
          );
          return { id, chat: where.id };
        },
        edit: (ref, part) => {
          const { id, chat: where } = ref as { id: number; chat: number };
          return tell(lab, 'editMessageText', part, { chat_id: where, message_id: id });
        },
      });
    },
  },
});
