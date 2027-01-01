import { definePlugin, HostError, type Message } from '@labstead/sdk';
import { explain } from '../_notify/errors.ts';
import { cut, escapeMarkdown, fitParts, isOver, OPEN, partsOf } from '../_notify/message.ts';

const MOST = 8000;
const priorityOf = (message: Message) => {
  if (message.urgent) return 10;
  if (isOver(message)) return 0;
  return message.tone === 'bad' ? 8 : 5;
};
const textOf = (message: Message) => {
  const { link, parts, text } = message;
  const body = parts
    ? fitParts(
        partsOf(message),
        (part) =>
          `- **${escapeMarkdown(part.title)}**${part.tone === 'ok' ? '' : `  \n  ${escapeMarkdown(part.text)}`}`,
        { most: MOST },
      )
    : escapeMarkdown(cut(text, MOST));
  return link ? `${body}\n\n[${OPEN}](<${link}>)` : body;
};

export default definePlugin({
  id: 'gotify',
  name: 'Gotify',
  what: 'Messages through an own server',
  about: 'Sends alerts to the Gotify app and its web page.',
  group: 'Notifications',
  popular: 57,
  logo: 'gotify',
  finds: {
    images: ['gotify/server', 'ghcr.io/gotify/server', 'gotify/server-arm64', 'gotify/server-arm7'],
    charts: ['gotify'],
    port: 80,
    probe: { path: '/version', contains: '"buildDate"' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'https://gotify.example.com' },
      token: { type: 'secret', label: 'App token' },
    },
    headers: { 'X-Gotify-Key': '{token}' },
    guide: {
      get: 'Get app token',
      steps: [
        'Open *Apps* and select *Create Application*',
        'Enter a name and select *Create*',
        'Show the token of the new application and copy it',
      ],
      access: 'Send messages',
      open: { label: 'Open apps', path: '/#/applications' },
      docs: 'https://gotify.net/docs/pushmsg',
    },
    test: async (lab) => {
      const { version } = await lab.get<{ version?: string }>('/version');
      if (!version) throw new HostError('answer', 'There is no Gotify server at this address');
      await lab.post('/message', {}, { ok: [400] }).catch(explain({ login: 'The app token is wrong' }));
      const apps = await lab.fetch('/application');
      if (apps.ok) throw new HostError('login', 'This is the token of a client. Use one from Apps');
      return { name: 'Gotify', version };
    },
  },
  notifier: {
    send: async (lab, message) => {
      const { title, link } = message;
      await lab.post('/message', {
        title: cut(title, 200),
        message: textOf(message),
        priority: priorityOf(message),
        extras: {
          'client::display': { contentType: 'text/markdown' },
          ...(link && { 'client::notification': { click: { url: link } } }),
        },
      });
    },
  },
});
