import { definePlugin, HostError, HttpError, type Message } from '@labstead/sdk';
import { type Any, bodyLine, cut, partsOf } from '../_notify/message.ts';

const MOST = 20_000;
type Values = Record<string, string>;

const valuesOf = (message: Message): Values => ({
  title: message.title,
  text: cut(message.parts ? partsOf(message).map(bodyLine).join('\n') : message.text, MOST),
  tone: message.tone,
  link: message.link ?? '',
  id: message.id ?? '',
  time: new Date().toISOString(),
});
const put = (template: string, values: Values, change = (value: string) => value) =>
  template.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? change(values[name]!) : whole));
const putDeep = (value: unknown, values: Values): unknown => {
  if (typeof value === 'string') return put(value, values);
  if (Array.isArray(value)) return value.map((one) => putDeep(one, values));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, putDeep(one, values)]));
};
const readTemplate = (text: string): { json: unknown } | undefined => {
  if (!/^\s*[[{]/.test(text) || /^\s*\{\w+\}/.test(text)) return undefined;
  try {
    return { json: JSON.parse(text) };
  } catch {
    throw new HostError('input', 'The body starts like JSON, but it is not valid');
  }
};
const fullBody = (message: Message) => ({
  ...valuesOf(message),
  parts: partsOf(message).map(({ id = '', title, text, tone, link = '' }) => ({ id, title, text, tone, link })),
});

const hasAuthorization = (lab: Any) =>
  lab.hash('sha256', lab.secret('authorization')).then(
    () => true,
    () => false,
  );

const requestOf = (method: string, template: string, message: Message) => {
  const values = valuesOf(message);
  if (method === 'GET') {
    const { title, text, tone, link, id } = values;
    return { query: { title, text: cut(text!, 1000), tone, link, id } as Values };
  }
  if (!template) return { json: fullBody(message) };
  const parsed = readTemplate(template);
  if (parsed) return { json: putDeep(parsed.json, values) };
  const isForm = /^[\w.[\]-]+=/.test(template);
  return {
    body: put(template, values, isForm ? encodeURIComponent : undefined),
    headers: { 'Content-Type': isForm ? 'application/x-www-form-urlencoded' : 'text/plain; charset=utf-8' },
  };
};

export default definePlugin({
  id: 'webhook',
  name: 'Webhook',
  what: 'Messages to any address',
  about: 'Sends alerts as a web request, for n8n, Node-RED and everything else that can receive one.',
  group: 'Notifications',
  icon: 'link',
  reach: ['{webhook}'],
  connect: {
    fields: {
      webhook: { type: 'secret', label: 'Address', example: 'https://n8n.example.com/webhook/…' },
      method: { type: 'choice', label: 'Method', choices: { POST: 'POST', PUT: 'PUT', GET: 'GET' }, default: 'POST' },
      body: {
        type: 'text',
        label: 'Body',
        optional: true,
        example: '{"message": "{title}: {text}"}',
        what: 'With {title}, {text}, {tone}, {link}, {id} and {time}. All of them as JSON when empty',
      },
      authorization: {
        type: 'secret',
        label: 'Authorization',
        optional: true,
        example: 'Bearer …',
        what: 'The value of the Authorization header',
      },
    },
    guide: {
      get: 'Set up webhook',
      steps: [
        'Create a webhook in the program that gets the messages and copy its address',
        'Leave the body empty, or write it the way the program expects it',
      ],
      access: 'What the address allows',
      docs: 'https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook/',
    },
    test: async (lab) => {
      readTemplate(lab.config.body ?? '');
      await lab.fetch(lab.secret('webhook'), { method: 'HEAD', redirect: 'manual' });
      return { name: 'Webhook', about: 'Only a test message shows if it arrives' };
    },
  },
  notifier: {
    send: async (lab, message) => {
      const { method = 'POST', body = '' } = lab.config;
      const { headers, ...request } = requestOf(method, body.trim(), message) as {
        headers?: Record<string, string>;
      } & Record<string, unknown>;
      const secret = await hasAuthorization(lab);
      const answer = await lab.fetch(lab.secret('webhook'), {
        method,
        ...request,
        headers: { ...headers, ...(secret && { Authorization: lab.secret('authorization') }) },
      });
      if (!answer.ok) throw new HttpError(answer.status, undefined, cut(await answer.text(), 200));
    },
  },
});
