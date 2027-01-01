import { address, type LabOf, secret, text } from '@labstead/sdk';

export const fields = {
  address: address({ optional: false, label: 'Address', example: 'http://192.0.2.10:3001' }),
  key: secret({ optional: true, label: 'API key' }),
  user: text({ optional: true, label: 'User' }),
  password: secret({ optional: true, label: 'Password' }),
  page: text({ optional: true, label: 'Status page', example: 'home' }),
};

export type KumaLab = LabOf<typeof fields, Record<never, never>>;
export type Way = 'session' | 'page' | 'metrics';

export const wayOf = ({ config }: KumaLab): Way => (config.user ? 'session' : config.page ? 'page' : 'metrics');
export const slugOf = (page: string) =>
  page
    .trim()
    .replace(/^.*\/status\//, '')
    .replace(/^\/+|\/+$/g, '')
    .toLowerCase();
export const linkOf = ({ config }: KumaLab, path: string) =>
  new URL(path, `${config.address.replace(/\/+$/, '')}/`).href;
