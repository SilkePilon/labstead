import { address, type LabOf, secret } from '@labstead/sdk';

export const fields = {
  address: address({ optional: false, label: 'Address', example: 'http://192.0.2.10' }),
  key: secret({ optional: false, label: 'API key' }),
};

export type NasLab = LabOf<typeof fields, Record<never, never>>;
