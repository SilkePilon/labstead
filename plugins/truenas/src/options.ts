import { address, type LabOf, secret, text } from '@labstead/sdk';

export const fields = {
  address: address({ optional: false, label: 'Address', example: 'https://192.0.2.10' }),
  user: text({ default: 'truenas_admin', label: 'User', what: 'The user the API key belongs to' }),
  key: secret({ optional: false, label: 'API key' }),
};

export type NasLab = LabOf<typeof fields, Record<never, never>>;
