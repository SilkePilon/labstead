import type { app, Draft } from '@labstead/sdk';
import { type HomeLab, pageAt } from './options.ts';
import { isSince, type Session, use } from './session.ts';
import type { Addon } from './shapes.ts';

const states: Record<string, Draft<typeof app>['state']> = {
  started: 'running',
  startup: 'starting',
  error: 'down',
};
const RENAMED = [2026, 2];

const ask = <T>(session: Session, method: 'get' | 'post', endpoint: string) =>
  session.call<T>('supervisor/api', { endpoint, method, timeout: method === 'get' ? 10 : 300 });

export const collectAddons = (lab: HomeLab) =>
  use(lab, async (session): Promise<Draft<typeof app>[]> => {
    const { components, version } = await session.call<{ components: string[]; version: string }>('get_config');
    if (!components.includes('hassio')) return [];
    const { addons } = await ask<{ addons: Addon[] }>(session, 'get', '/addons');
    const page = isSince(version, RENAMED) ? '/config/app' : '/hassio/addon';
    return addons.map(({ slug, name, description, state, version: installed }) => ({
      id: slug,
      name,
      about: description,
      link: pageAt(lab, `${page}/${encodeURIComponent(slug)}/info`),
      state: states[state] ?? 'stopped',
      version: installed ?? undefined,
      cannot: state === 'started' || state === 'startup' ? ['start'] : ['stop', 'restart'],
    }));
  });

export async function power(lab: HomeLab, slug: string, change: 'start' | 'stop' | 'restart'): Promise<void> {
  await use(lab, (session) => ask(session, 'post', `/addons/${encodeURIComponent(slug)}/${change}`));
  lab.refresh('addons');
}
