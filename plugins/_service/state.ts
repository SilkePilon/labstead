import { type app, type Draft, HostError } from '@labstead/sdk';
import { type Any, pageAt } from '../_media/api.ts';

type App = Draft<typeof app>;
export type About = Pick<App, 'id' | 'name'> & Partial<App>;

const gone = new Set(['refused', 'connect', 'timeout', 'service', 'answer', 'name']);

export async function serviceState(lab: Any, about: About, read: () => Promise<Partial<App>>): Promise<App> {
  const address = new URL(pageAt(lab, '/'));
  const port = address.port || (address.protocol === 'https:' ? '443' : '80');
  const base = { link: address.href, addresses: [`${address.hostname}:${port}`], ...about };
  try {
    return { ...base, state: 'running', ...(await read()) };
  } catch (error) {
    if (error instanceof HostError && gone.has(error.code)) return { ...base, state: 'down', problem: error.message };
    throw error;
  }
}
