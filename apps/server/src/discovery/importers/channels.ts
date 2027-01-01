import type { ImportedConnection } from '@labstead/sdk';
import { type Row, wordOf } from './read/text.ts';

const channels: Record<string, [plugin: string, fields: Record<string, string>]> = {
  ntfy: [
    'ntfy',
    {
      address: 'ntfyserverurl',
      topic: 'ntfytopic',
      username: 'ntfyusername',
      password: 'ntfypassword',
      key: 'ntfyaccesstoken',
    },
  ],
  gotify: ['gotify', { address: 'gotifyserverurl', key: 'gotifyapplicationToken' }],
  telegram: ['telegram', { key: 'telegramBotToken', chat: 'telegramChatID' }],
  discord: ['discord', { webhook: 'discordWebhookUrl' }],
  slack: ['slack', { webhook: 'slackwebhookURL' }],
  webhook: ['webhook', { webhook: 'webhookURL' }],
  pushover: ['pushover', { username: 'pushoveruserkey', key: 'pushoverapptoken' }],
  smtp: [
    'mail',
    {
      host: 'smtpHost',
      port: 'smtpPort',
      username: 'smtpUsername',
      password: 'smtpPassword',
      from: 'smtpFrom',
      to: 'smtpTo',
    },
  ],
};
export const channelNames = new Set(Object.values(channels).map(([plugin]) => plugin));

export function channelOf(type: string, name: string | undefined, config: Row): ImportedConnection | undefined {
  const known = channels[type];
  if (!known) return undefined;
  const [plugin, names] = known;
  const fields = Object.entries(names).flatMap(([field, from]) => {
    const value = wordOf(config[from]);
    return value === undefined ? [] : [[field, value] as const];
  });
  return fields.length ? { plugin, ...(name ? { name } : {}), fields: Object.fromEntries(fields) } : undefined;
}

const decoded = (text: string | undefined) => (text ? decodeURIComponent(text) : undefined);
const filled = (fields: Record<string, string | undefined>) =>
  Object.fromEntries(Object.entries(fields).filter((entry): entry is [string, string] => Boolean(entry[1])));

export function channelFromAddress(text: string): ImportedConnection | undefined {
  const [, scheme = '', rest = ''] = /^([a-z]+):\/\/(.+)$/i.exec(text.trim()) ?? [];
  if (!rest || !URL.canParse(`http://${rest}`)) return undefined;
  const url = new URL(`http://${rest}`);
  const way =
    url.searchParams.get('scheme') ??
    (/^(yes|true|1)$/i.test(url.searchParams.get('disabletls') ?? '') ? 'http' : 'https');
  const path = url.pathname.split('/').filter(Boolean);
  const [user, password] = [decoded(url.username), decoded(url.password)];
  switch (scheme.toLowerCase()) {
    case 'ntfy':
      return {
        plugin: 'ntfy',
        fields: filled({ address: `${way}://${url.host}`, topic: path[0], username: user, password }),
      };
    case 'gotify':
      return {
        plugin: 'gotify',
        fields: filled({ address: `${way}://${[url.host, ...path.slice(0, -1)].join('/')}`, key: path.at(-1) }),
      };
    case 'discord':
      return {
        plugin: 'discord',
        fields: filled({ webhook: `https://discord.com/api/webhooks/${rest.split('@')[1]?.split(/[/?]/)[0]}/${user}` }),
      };
    case 'telegram':
      return {
        plugin: 'telegram',
        fields: filled({
          key: rest.split('@')[0],
          chat: new URLSearchParams(rest.split('?')[1]).get('chats')?.split(',')[0],
        }),
      };
    default:
      return undefined;
  }
}
