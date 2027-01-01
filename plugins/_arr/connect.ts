import { HostError } from '@labstead/sdk';
import type { Any, Row } from './api.ts';
import type { Product } from './product.ts';

type Service = Pick<Product, 'api' | 'name' | 'docs' | 'only'>;

export const testOf =
  ({ api, name, only }: Service) =>
  async (lab: Any) => {
    const status = await lab.get<Row | string | null>(`${api}/system/status`).catch((error: unknown) => {
      if (error instanceof HostError && error.code === 'missing')
        throw new Error(`There is no ${name} with API ${api.slice(-2)} here. Check the address and the version`);
      throw error;
    });
    if (!status || typeof status !== 'object' || !status.appName)
      throw new Error(`There is no ${name} at this address`);
    if (status.appName !== name) throw new Error(`This is ${status.appName}, not ${name}`);
    if (only && !String(status.version).startsWith(`${only.major}.`)) throw new Error(only.why);
    return { name: status.instanceName || name, version: status.version };
  };

export const connectOf = (service: Service & Pick<Product, 'port'>) => ({
  fields: {
    address: { type: 'address', label: 'Address', example: `http://192.0.2.10:${service.port}` },
    key: { type: 'secret', label: 'API key' },
  } as const,
  headers: { 'X-Api-Key': '{key}' },
  guide: {
    get: 'Get API key',
    steps: ['Open *Settings*, then *General*', 'Copy the text next to *API Key* under *Security*'],
    access: `Everything in ${service.name}`,
    why: `${service.name} has one key, and it allows everything`,
    wide: true,
    open: { label: 'Open settings', path: '/settings/general' },
    docs: service.docs,
  },
  test: testOf(service),
});
