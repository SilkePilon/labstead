import { definePlugin, HostError, type Message } from '@labstead/sdk';
import { type Any, bodyLine, cut, fitParts, isOver, OPEN, partsOf } from '../_notify/message.ts';

const API = 'https://api.pushover.net/1';
const MOST = { title: 250, message: 1024, link: 512 };
interface Answer {
  status: number;
  errors?: string[];
  devices?: string[];
}

const deviceOf = ({ config }: Any): string | undefined => config.device?.trim() || undefined;
const priorityOf = (message: Message) => {
  if (isOver(message)) return -1;
  return message.urgent || message.tone === 'bad' ? 1 : 0;
};
const textOf = (message: Message) =>
  message.parts ? fitParts(partsOf(message), bodyLine, { most: MOST.message }) : cut(message.text, MOST.message);

const faultOf = (errors: string[] = []) => {
  const text = errors.join('. ');
  if (/application token/.test(text)) return new HostError('login', 'The API token is wrong');
  if (/user (identifier|key)/.test(text)) return new HostError('login', 'The user key is wrong');
  return new HostError('input', text || 'Pushover refused the message');
};
const ask = async (lab: Any, path: string, body: object): Promise<Answer> => {
  const answer = await lab.fetch(`${API}${path}`, {
    method: 'POST',
    json: { token: lab.secret('token'), user: lab.secret('user'), ...body },
  });
  if (answer.status === 429) throw new HostError('limit', 'The monthly limit of Pushover is reached');
  if (answer.status >= 500) throw new HostError('service');
  const result = await answer.json<Answer>();
  if (result.status !== 1) throw faultOf(result.errors);
  return result;
};

export default definePlugin({
  id: 'pushover',
  name: 'Pushover',
  what: 'Messages on phones and computers',
  about: 'Sends alerts to the Pushover app.',
  group: 'Notifications',
  popular: 30,
  logo: 'pushover',
  reach: ['api.pushover.net'],
  connect: {
    fields: {
      user: { type: 'secret', label: 'User key' },
      token: { type: 'secret', label: 'API token' },
      device: { type: 'text', label: 'Device', optional: true, what: 'All devices when empty' },
    },
    guide: {
      get: 'Get keys',
      steps: [
        'Sign in and copy *Your User Key* at the top',
        'Select *Create an Application/API Token* at the bottom',
        'Enter a name, select *Create Application* and copy the token',
      ],
      access: 'Send messages',
      open: { label: 'Open Pushover', url: 'https://pushover.net/' },
      docs: 'https://pushover.net/api',
    },
    test: async (lab) => {
      const device = deviceOf(lab);
      const { devices = [] } = await ask(lab, '/users/validate.json', device ? { device } : {});
      return { name: 'Pushover', about: devices.length === 1 ? '1 device' : `${devices.length} devices` };
    },
  },
  notifier: {
    send: async (lab, message) => {
      const { title, link } = message;
      const device = deviceOf(lab);
      await ask(lab, '/messages.json', {
        title: cut(title, MOST.title),
        message: textOf(message) || title,
        priority: priorityOf(message),
        ...(device && { device }),
        ...(link && link.length <= MOST.link && { url: link, url_title: OPEN }),
      });
    },
  },
});
