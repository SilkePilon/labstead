import { definePlugin, type Message, type MessagePart } from '@labstead/sdk';
import { deliver } from '../_notify/deliver.ts';
import { explain } from '../_notify/errors.ts';
import { colorNumber, cut, escapeMarkdown, isOver, OPEN, partsOf } from '../_notify/message.ts';

const SILENT = 1 << 12;
const MOST_EMBEDS = 10;
const MOST_LETTERS = 6000;
const MOST_TEXT = 1500;

const embedOf = ({ title, text, tone }: MessagePart) => ({
  title: cut(escapeMarkdown(title), 250),
  description: cut(escapeMarkdown(text), MOST_TEXT),
  color: colorNumber(tone),
});
const embedsOf = (message: Message) => {
  const all = partsOf(message).map(embedOf);
  const shown: typeof all = [];
  let used = 0;
  for (const embed of all.slice(0, MOST_EMBEDS)) {
    used += embed.title.length + embed.description.length;
    if (used > MOST_LETTERS) break;
    shown.push(embed);
  }
  return { embeds: shown, rest: all.length - shown.length };
};
const bodyOf = (message: Message) => {
  const { embeds, rest } = embedsOf(message);
  return {
    ...(message.parts && { content: rest > 0 ? `**${message.title}**, ${rest} more` : `**${message.title}**` }),
    embeds,
    allowed_mentions: { parse: [] },
    ...(message.link && {
      components: [{ type: 1, components: [{ type: 2, style: 5, label: OPEN, url: message.link }] }],
    }),
  };
};
const wrong = {
  blocked: 'This is not the address of a Discord webhook',
  input: 'Discord refused the message',
  login: 'The webhook was deleted or the address is not complete',
  missing: 'The webhook was deleted or the address is not complete',
};

export default definePlugin({
  id: 'discord',
  name: 'Discord',
  what: 'Messages in a channel',
  about: 'Sends alerts to a Discord channel, and changes the message when an issue is over.',
  group: 'Notifications',
  popular: 45,
  logo: 'discord',
  reach: ['discord.com', 'discordapp.com'],
  connect: {
    fields: {
      webhook: { type: 'secret', label: 'Webhook address', example: 'https://discord.com/api/webhooks/…' },
    },
    guide: {
      get: 'Create webhook',
      steps: [
        'Open *Edit Channel* of the channel, then *Integrations*',
        'Select *Create Webhook*, or *Webhooks* and *New Webhook*',
        'Open the new webhook and select *Copy Webhook URL*',
      ],
      access: 'Send messages to one channel',
      docs: 'https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks',
    },
    test: async (lab) => {
      const { id, name } = await lab
        .get<{ id: string; name?: string }>(lab.secret('webhook'))
        .catch(explain({ ...wrong, input: wrong.missing }));
      if (!id) throw new Error(wrong.blocked);
      return { name: 'Discord', same: id, ...(name && { about: `Sends as ${name}` }) };
    },
  },
  notifier: {
    send: (lab, message) => {
      const webhook = lab.secret('webhook');
      return deliver(lab, message, {
        send: async (next) => {
          const { id } = await lab
            .post<{ id: string }>(
              webhook,
              { ...bodyOf(next), ...(isOver(next) && { flags: SILENT }) },
              { query: { wait: true, with_components: true } },
            )
            .catch(explain(wrong));
          return id;
        },
        edit: (id, part) =>
          lab.patch(`${webhook}/messages/${encodeURIComponent(String(id))}`, bodyOf(part), {
            query: { with_components: true },
          }),
      });
    },
  },
});
