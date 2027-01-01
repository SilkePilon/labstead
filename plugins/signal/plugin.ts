import { definePlugin, HostError, HttpError, type Message } from '@labstead/sdk';
import { deliver } from '../_notify/deliver.ts';
import { bodyOf } from '../_notify/errors.ts';
import { type Any, bodyLine, cut, fitParts, marks, partsOf } from '../_notify/message.ts';

const MOST = 1900;

const textOf = (message: Message) => {
  const { title, text, tone, parts, link } = message;
  const body = parts
    ? fitParts(partsOf(message), (part) => `${marks[part.tone]} ${bodyLine(part)}`, { most: MOST })
    : cut(text, MOST);
  const head = parts ? title : `${marks[tone]} ${title}`;
  return [head, body, ...(link ? [link] : [])].filter(Boolean).join('\n');
};
const recipientsOf = (text: string) =>
  text
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map((one) => (/^\+?[\d().-]+$/.test(one) ? `+${one.replace(/\D/g, '')}` : one));

async function sender(lab: Any): Promise<string> {
  const own = lab.config.number?.trim();
  const accounts = (await lab.get<(string | { number?: string })[]>('/v1/accounts')).flatMap((account) => {
    const number = typeof account === 'string' ? account : account.number;
    return number ? [number] : [];
  });
  if (own) {
    const [number] = recipientsOf(own);
    if (!accounts.includes(number!)) throw new HostError('missing', `${own} is not linked to this server`);
    return number!;
  }
  if (accounts.length === 1) return accounts[0]!;
  throw new HostError(
    'input',
    accounts.length ? 'Several accounts are linked. Enter the number of one' : 'No Signal account is linked yet',
  );
}
const ask = async (lab: Any, body: Record<string, unknown>) => {
  const number = await sender(lab);
  const recipients = recipientsOf(lab.config.recipients);
  return lab
    .post<{ timestamp: string }>(
      '/v2/send',
      { number, recipients, text_mode: 'normal', ...(recipients.includes(number) && { notify_self: true }), ...body },
      { timeout: '18s' },
    )
    .catch((error: unknown) => {
      const text = bodyOf(error).error;
      if (!(error instanceof HttpError) || typeof text !== 'string') throw error;
      throw new HostError(error.code, cut(text, 200));
    });
};

export default definePlugin({
  id: 'signal',
  name: 'Signal',
  what: 'Messages in a chat or group',
  about: 'Sends alerts through signal-cli-rest-api, and changes the message when an issue is over.',
  group: 'Notifications',
  logo: 'signal',
  finds: {
    images: ['bbernhard/signal-cli-rest-api'],
    charts: ['signal-cli-rest-api'],
    port: 8080,
    probe: { path: '/v1/about', contains: '"versions"' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8080' },
      recipients: {
        type: 'text',
        label: 'Recipients',
        example: '+31600000000',
        what: 'Phone numbers or group IDs, with a comma between them',
      },
      number: { type: 'text', label: 'Sender', optional: true, what: 'Only needed with several linked accounts' },
    },
    guide: {
      get: 'Set up Signal',
      steps: [
        'Start *signal-cli-rest-api* and open */v1/qrcodelink?device_name=home* on it',
        'Open Signal on the phone, then *Settings*, *Linked devices*, and scan the code',
        'Enter the phone numbers that get the messages',
      ],
      access: 'The linked account',
      wide: true,
      why: 'Signal has no keys for programs. Everybody who reaches the server can use the account',
      docs: 'https://github.com/bbernhard/signal-cli-rest-api#getting-started',
    },
    test: async (lab) => {
      const { version, versions } = await lab.get<{ version?: string; versions?: string[] }>('/v1/about');
      if (!versions) throw new HostError('answer', 'There is no signal-cli-rest-api at this address');
      if (!versions.includes('v2'))
        throw new HostError('answer', 'This version is too old, it has no version 2 of the API');
      if (!recipientsOf(lab.config.recipients).length) throw new HostError('input', 'Enter at least one recipient');
      await sender(lab);
      return { name: 'Signal', ...(version && version !== 'unset' && { version }) };
    },
  },
  notifier: {
    send: (lab, message) =>
      deliver(lab, message, {
        send: async (next) => (await ask(lab, { message: textOf(next) })).timestamp,
        edit: (time, part) => ask(lab, { message: textOf(part), edit_timestamp: Number(time) }),
      }),
  },
});
