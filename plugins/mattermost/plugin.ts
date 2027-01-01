import { definePlugin, HostError, HttpError, type Message } from '@labstead/sdk';
import { type Any, colors, cut, escapeMarkdown, isOver, OPEN, partsOf } from '../_notify/message.ts';

const MOST_TEXT = 3000;
const MOST_PARTS = 15;

const attachmentsOf = (message: Message) => {
  const { link } = message;
  const parts = partsOf(message);
  const rest = parts.length - MOST_PARTS;
  const open = link ? `[${OPEN}](<${link}>)` : '';
  const shown = parts.slice(0, MOST_PARTS).map((part, index, all) => ({
    fallback: cut(`${part.title}. ${part.text}`, 300),
    color: colors[part.tone],
    title: cut(part.title, 250),
    ...(part.link && { title_link: part.link }),
    text: [
      escapeMarkdown(cut(part.text, MOST_TEXT)),
      ...(index === all.length - 1 && rest <= 0 && open ? [open] : []),
    ].join('\n\n'),
  }));
  return rest > 0
    ? [...shown, { fallback: `${rest} more`, text: [`${rest} more`, open].filter(Boolean).join('\n\n') }]
    : shown;
};
const post = async (lab: Any, body: object) => {
  const answer = await lab.fetch(lab.secret('webhook'), { method: 'POST', json: body });
  return { status: answer.status, text: await answer.text() };
};
const isMattermost = (text: string) => /incoming_webhook|incoming_hook|incoming webhook/i.test(text);
const NO_CHANNEL = { text: 'Connection test', channel: 'labstead-no-such-channel' };

export default definePlugin({
  id: 'mattermost',
  name: 'Mattermost',
  what: 'Messages in a channel',
  about: 'Sends alerts to a Mattermost channel.',
  group: 'Notifications',
  popular: 43,
  logo: 'mattermost',
  reach: ['{webhook}'],
  connect: {
    fields: {
      webhook: { type: 'secret', label: 'Webhook address', example: 'https://chat.example.com/hooks/…' },
    },
    guide: {
      get: 'Create webhook',
      steps: [
        'Open the menu at the top left, then *Integrations*',
        'Select *Incoming Webhooks*, then *Add Incoming Webhook*',
        'Enter a title, choose the channel and select *Save*',
        'Copy the address',
      ],
      access: 'Send messages to one channel',
      docs: 'https://docs.mattermost.com/developers/integrate/webhooks/incoming',
    },
    test: async (lab) => {
      const { status, text } = await post(lab, NO_CHANNEL);
      if (!isMattermost(text)) throw new HostError('answer', 'There is no Mattermost webhook at this address');
      if (status !== 404) throw new HostError('login', 'The webhook was deleted or the address is wrong');
      return { name: 'Mattermost' };
    },
  },
  notifier: {
    send: async (lab, message) => {
      const { status, text } = await post(lab, {
        ...(message.parts && { text: `**${escapeMarkdown(message.title)}**` }),
        attachments: attachmentsOf(message),
        ...(isOver(message) && { silent: true }),
      });
      if (status === 400 && isMattermost(text))
        throw new HostError('input', 'The webhook was deleted or refuses the message');
      if (status !== 200) throw new HttpError(status, undefined, text);
    },
  },
});
