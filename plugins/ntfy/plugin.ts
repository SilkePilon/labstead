import { definePlugin, HostError, type Message } from '@labstead/sdk';
import { explain } from '../_notify/errors.ts';
import { bodyLine, cut, cutBytes, fitParts, isOver, OPEN, partsOf } from '../_notify/message.ts';

const tags = { bad: 'rotating_light', look: 'warning', ok: 'white_check_mark' } as const;
const bytes = (text: string) => new TextEncoder().encode(text).length;
const MOST_BYTES = 4000;

const priorityOf = (message: Message) => {
  if (message.urgent) return 5;
  if (isOver(message)) return 2;
  return message.tone === 'bad' ? 4 : 3;
};
const textOf = (message: Message) =>
  message.parts
    ? fitParts(partsOf(message), bodyLine, { most: MOST_BYTES, size: bytes })
    : cutBytes(message.text, MOST_BYTES);

export default definePlugin({
  id: 'ntfy',
  name: 'ntfy',
  what: 'Messages on phones and computers',
  about: 'Sends alerts to the ntfy app, through ntfy.sh or an own server.',
  group: 'Notifications',
  popular: 51,
  logo: 'ntfy',
  finds: {
    images: ['binwiederhier/ntfy'],
    charts: ['ntfy'],
    port: 80,
    probe: { path: '/v1/health', contains: '"healthy"' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Server', default: 'https://ntfy.sh', example: 'https://ntfy.sh' },
      topic: {
        type: 'secret',
        label: 'Topic',
        what: 'Works as a password. Anyone who knows it can read the messages',
      },
      token: { type: 'secret', label: 'Access token', optional: true, what: 'Only for a protected topic' },
    },
    headers: { Authorization: 'Bearer {token}' },
    guide: {
      get: 'Set up topic',
      steps: [
        'Think of a long name that nobody can guess, with letters, digits, *-* and *_*',
        'Open the ntfy app and select *Subscribe to topic*',
        'Enter the name there and here. With an own server, enter its address too',
      ],
      access: 'Send messages to one topic',
      open: { label: 'Open ntfy', path: '/app' },
      docs: 'https://docs.ntfy.sh/publish/',
    },
    test: async (lab) => {
      const health = await lab
        .get<{ healthy?: boolean }>('/v1/health')
        .catch(explain({ login: 'The access token is wrong' }));
      if (health?.healthy === undefined) throw new HostError('answer', 'There is no ntfy server at this address');
      await lab.get('/v1/account').catch(explain({ login: 'The access token is wrong' }));
      await lab
        .get(`/${lab.secret('topic')}/auth`, { ok: [403] })
        .catch(
          explain({ missing: 'A topic has up to 64 letters, digits, - and _', login: 'The access token is wrong' }),
        );
      return { name: 'ntfy', about: 'Anyone who knows the topic can read the messages' };
    },
  },
  notifier: {
    send: async (lab, message) => {
      const { id, title, tone, link } = message;
      await lab
        .post('/', {
          topic: lab.secret('topic'),
          title: cut(title, 200),
          message: textOf(message),
          priority: priorityOf(message),
          tags: [tags[tone]],
          ...(link && { click: link, actions: [{ action: 'view', label: OPEN, url: link }] }),
          ...(id && { sequence_id: id.replace(/[^\w-]/g, '_').slice(0, 64) }),
        })
        .catch(explain({ denied: 'This topic is protected. Enter a token that may write to it' }));
    },
  },
});
