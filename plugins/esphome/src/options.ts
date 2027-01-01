import { address, type LabOf, secret, text } from '@labstead/sdk';

export const fields = {
  address: address({ optional: false, label: 'Address', example: 'http://192.0.2.10:6052' }),
  user: text({ optional: true, label: 'User' }),
  password: secret({ optional: true, label: 'Password' }),
};

export type BuilderLab = LabOf<typeof fields, Record<never, never>>;

export const pageAt = (lab: BuilderLab, path: string) => {
  const place = lab.config.address.trim().replace(/\/+$/, '');
  return `${/^https?:\/\//i.test(place) ? '' : 'http://'}${place}${path}`;
};
