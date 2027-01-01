import { address, type LabOf, secret, text } from '@labstead/sdk';

export const fields = {
  address: address({ optional: false, label: 'Address', example: 'http://192.0.2.10' }),
  user: text({ default: 'admin', label: 'User' }),
  password: secret({ optional: false, label: 'Password' }),
};

export type NasLab = LabOf<typeof fields, Record<never, never>>;
