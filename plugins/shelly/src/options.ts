import { address, type LabOf, secret, text } from '@labstead/sdk';

export const fields = {
  address: address({ optional: false, label: 'Address', example: 'http://192.0.2.20' }),
  more: text({ optional: true, label: 'Other devices', what: 'Addresses with a comma between them' }),
  user: text({ default: 'admin', label: 'User' }),
  password: secret({ optional: true, label: 'Password' }),
};

export type ShellyLab = LabOf<typeof fields, Record<never, never>>;

const baseOf = (place: string) => {
  const bare = place.trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(bare) ? bare : `http://${bare}`;
};
export const placesOf = (lab: ShellyLab): string[] => [
  ...new Set([lab.config.address, ...(lab.config.more ?? '').split(/[\s,;]+/)].filter(Boolean).map(baseOf)),
];
