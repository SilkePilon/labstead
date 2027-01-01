import { address, HttpError, type LabOf, secret, text } from '@labstead/sdk';

export const fields = {
  address: address({ optional: false, label: 'Address', example: 'https://192.0.2.10:8971' }),
  user: text({ optional: true, label: 'User', what: 'Not needed on port 5000' }),
  password: secret({ optional: true, label: 'Password' }),
};

export type CameraLab = LabOf<typeof fields, Record<never, never>>;

export const pageAt = (lab: CameraLab, path: string) => {
  const place = lab.config.address.trim().replace(/\/+$/, '');
  return `${/^https?:\/\//i.test(place) ? '' : 'http://'}${place}${path}`;
};

export async function signIn(lab: CameraLab): Promise<{ ttl: string }> {
  if (lab.config.user)
    await lab
      .post('/api/login', { user: lab.config.user, password: lab.secret('password') })
      .catch((error: unknown) => {
        if (error instanceof HttpError && error.status === 404) return;
        throw error;
      });
  return { ttl: '12h' };
}
