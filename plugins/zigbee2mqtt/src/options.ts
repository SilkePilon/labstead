import { address, type LabOf, secret } from '@labstead/sdk';

export const fields = {
  address: address({ optional: false, label: 'Address', example: 'http://192.0.2.10:8080' }),
  token: secret({ optional: true, label: 'Token' }),
};

export type BridgeLab = LabOf<typeof fields, Record<never, never>>;

export const pageAt = (lab: BridgeLab, path: string) => {
  const place = lab.config.address.trim().replace(/\/+$/, '');
  return `${/^https?:\/\//i.test(place) ? '' : 'http://'}${place}${path}`;
};
