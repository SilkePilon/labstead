import { address, type LabOf, secret } from '@labstead/sdk';

export const fields = {
  address: address({ optional: false, label: 'Address', example: 'http://homeassistant.local:8123' }),
  token: secret({ optional: false, label: 'Access token' }),
};

export type HomeLab = LabOf<typeof fields, Record<never, never>>;

export const pageAt = (lab: HomeLab, path: string) => {
  const place = lab.config.address.trim().replace(/\/+$/, '');
  return `${/^https?:\/\//i.test(place) ? '' : 'http://'}${place}${path}`;
};
