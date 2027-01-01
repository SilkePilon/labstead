import type { LabOf } from '@labstead/sdk';

export const fields = {
  address: { type: 'address', label: 'Address', example: '192.0.2.10' },
  user: { type: 'text', label: 'User', optional: true },
  password: { type: 'secret', label: 'Password', optional: true },
} as const;

export type UpsLab = LabOf<typeof fields, Record<never, never>>;
