import { address, type LabOf, secret, text } from '@labstead/sdk';

export const fields = {
  address: address({ optional: false, label: 'Address', example: 'https://192.0.2.10:5001' }),
  user: text({ optional: false, label: 'User' }),
  password: secret({ optional: false, label: 'Password' }),
  code: text({ optional: true, label: 'Two-step code', what: 'The 6 digits of the sign-in app. Only used once' }),
};

export type NasLab = LabOf<typeof fields, Record<never, never>>;
