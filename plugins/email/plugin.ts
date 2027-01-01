import { definePlugin, HostError } from '@labstead/sdk';
import type { Any } from '../_notify/message.ts';
import { type Envelope, mailOf } from './src/mail.ts';
import { serverOf } from './src/servers.ts';
import { Smtp } from './src/smtp.ts';

const address = /^[^\s@<>"(),:;[\]\\]+@[^\s@<>"(),:;[\]\\]+$/;
const addressOf = (text: string): string => {
  const plain = /<([^>]+)>\s*$/.exec(text)?.[1]?.trim() ?? text.trim();
  if (!address.test(plain)) throw new HostError('input', `"${plain}" is not an email address`);
  const at = plain.lastIndexOf('@');
  const domain = new URL(`http://${plain.slice(at + 1)}`).hostname;
  if (!/^[\x21-\x7e]+$/.test(plain.slice(0, at)))
    throw new HostError('input', `"${plain}" has letters that mail servers do not accept`);
  return `${plain.slice(0, at)}@${domain}`;
};
const envelopeOf = ({ config }: Any): Envelope => ({
  from: addressOf(config.from?.trim() || config.user),
  to: config.to
    .split(/[,;]/)
    .filter((one: string) => one.trim())
    .map(addressOf),
});

async function open(lab: Any): Promise<Smtp> {
  const { server, user, from } = lab.config;
  const smtp = await Smtp.open(lab, serverOf(server, user?.trim() || from?.trim() || ''));
  try {
    if (user?.trim()) await smtp.signIn(user.trim(), lab.secret('password'));
    return smtp;
  } catch (error) {
    await smtp.close();
    throw error;
  }
}

export default definePlugin({
  id: 'email',
  name: 'Email',
  what: 'Messages by email',
  about: 'Sends alerts through a mail provider or an own mail server.',
  group: 'Notifications',
  icon: 'mail',
  reach: [
    '{server}',
    'smtp.gmail.com:465',
    'smtp.mail.me.com:587',
    'smtp.mail.yahoo.com:465',
    'smtp.fastmail.com:465',
    'mail.gmx.net:465',
    'smtp.mailbox.org:465',
  ],
  connect: {
    via: 'none',
    fields: {
      to: { type: 'text', label: 'Send to', example: 'alex@example.com', what: 'Several with a comma between them' },
      user: {
        type: 'text',
        label: 'User name',
        optional: true,
        example: 'home@example.com',
        what: 'Mostly the email address of the sender',
      },
      password: { type: 'secret', label: 'Password', optional: true },
      server: {
        type: 'text',
        label: 'Server',
        optional: true,
        example: 'mail.example.com:587',
        what: 'Known for Gmail, iCloud, Yahoo, Fastmail, GMX and mailbox.org',
      },
      from: { type: 'text', label: 'Sender', optional: true, what: 'The user name when empty' },
    },
    guide: {
      get: 'Get app password',
      steps: [
        'Turn on sign-in in two steps for the account, when the provider asks for it',
        'Create an *app password* in the security settings of the account and copy it',
        'For an own mail server, create a user that may only send',
      ],
      access: 'Send email',
      open: { label: 'Open Google', url: 'https://myaccount.google.com/apppasswords' },
      docs: 'https://support.google.com/mail/answer/185833',
    },
    test: async (lab) => {
      const { from, to } = envelopeOf(lab);
      if (!to.length) throw new HostError('input', 'Enter at least one address under Send to');
      const smtp = await open(lab);
      try {
        await smtp.envelope(from, to, true);
      } finally {
        await smtp.close();
      }
      return { name: 'Email', about: `Sends to ${to.length === 1 ? to[0] : `${to.length} addresses`}` };
    },
  },
  notifier: {
    send: async (lab, message) => {
      const envelope = envelopeOf(lab);
      const smtp = await open(lab);
      try {
        await smtp.envelope(envelope.from, envelope.to);
        await smtp.data(mailOf(message, envelope));
      } finally {
        await smtp.close();
      }
    },
  },
});
