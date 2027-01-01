import { definePlugin, HostError, HttpError, type Message } from '@labstead/sdk';
import { bodyOf } from '../_notify/errors.ts';
import { type Any, bodyLine, cut, fitParts, isOver, partsOf } from '../_notify/message.ts';

const MOST = 3000;
const types = { bad: 'failure', look: 'warning', ok: 'success' } as const;
const tagOf = ({ config }: Any): string | undefined => config.tag?.trim() || undefined;
const keyOf = ({ config }: Any) => encodeURIComponent(config.name?.trim() || 'apprise');

const textOf = (message: Message) => {
  const body = message.parts ? fitParts(partsOf(message), bodyLine, { most: MOST }) : cut(message.text, MOST);
  return [body || message.title, ...(message.link ? [message.link] : [])].join('\n\n');
};
const urlsOf = async (lab: Any): Promise<number> => {
  const answer = await lab.fetch(`/json/urls/${keyOf(lab)}`, {
    query: { privacy: 1, tag: tagOf(lab) ?? 'all' },
  });
  if (answer.status === 401) throw new HostError('login');
  if (answer.status === 403) throw new HostError('denied', 'The server does not show its configuration');
  if (answer.status === 204 || answer.status === 404) return 0;
  if (!answer.ok) throw new HttpError(answer.status, undefined, await answer.text());
  const { urls } = await answer.json<{ urls?: unknown[] }>();
  return urls?.length ?? 0;
};

export default definePlugin({
  id: 'apprise',
  name: 'Apprise',
  what: 'Messages to over 100 services',
  about: 'Sends alerts through an Apprise API server to every service that is set up there.',
  group: 'Notifications',
  popular: 28,
  logo: 'apprise',
  finds: {
    images: ['caronc/apprise', 'ghcr.io/caronc/apprise', 'lscr.io/linuxserver/apprise-api', 'linuxserver/apprise-api'],
    charts: ['apprise', 'apprise-api'],
    port: 8000,
    probe: { path: '/status', contains: 'OK' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8000' },
      name: {
        type: 'text',
        label: 'Configuration',
        default: 'apprise',
        what: 'The name under which the services are saved',
      },
      tag: { type: 'text', label: 'Tag', optional: true, what: 'Only services with this tag' },
      user: { type: 'text', label: 'User', optional: true },
      password: { type: 'secret', label: 'Password', optional: true, what: 'Only when the server asks for one' },
    },
    basic: { user: '{user}', password: '{password}' },
    guide: {
      get: 'Set up services',
      steps: [
        'Open Apprise, then *Configuration Manager*',
        'Add a line with the address of each service and select *Save Configuration*',
        'Enter the name of the configuration, the last part of the page address',
      ],
      access: 'Send messages',
      open: { label: 'Open Apprise', path: '/' },
      docs: 'https://github.com/caronc/apprise-api#readme',
    },
    test: async (lab) => {
      const count = await urlsOf(lab);
      if (!count) throw new HostError('missing', 'There are no services in this configuration');
      return { name: 'Apprise', about: count === 1 ? '1 service' : `${count} services` };
    },
  },
  notifier: {
    send: async (lab, message) => {
      const tag = tagOf(lab);
      await lab
        .post(
          `/notify/${keyOf(lab)}`,
          {
            title: cut(message.title, 250),
            body: textOf(message),
            type: message.tone === 'ok' && !isOver(message) ? 'info' : types[message.tone],
            format: 'text',
            ...(tag && { tag }),
          },
          { timeout: '18s' },
        )
        .catch((error: unknown) => {
          if (!(error instanceof HttpError)) throw error;
          if (error.status === 424) throw new HostError('service', 'At least one service did not accept the message');
          const text = bodyOf(error).error;
          throw typeof text === 'string' ? new HostError(error.code, cut(text, 200)) : error;
        });
    },
  },
});
