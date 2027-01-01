import type { KnownAddress } from '@labstead/protocol';
import type { Foundation } from '../foundation.ts';
import { homeName, type Visit } from '../http/visit.ts';

type Saved = Record<string, number>;

export const createAddresses = (core: Foundation) => {
  const own = core.config.url ? new URL(core.config.url).host : null;
  let saved = JSON.parse(core.settings.state('addresses') ?? '{}') as Saved;
  const write = (next: Saved) => {
    saved = next;
    core.settings.remember('addresses', JSON.stringify(next));
  };
  return {
    knows: ({ host }: Pick<Visit, 'host'>) =>
      core.config.demo || host === own || Object.hasOwn(saved, host) || homeName(new URL(`http://${host}`).hostname),
    list: (): KnownAddress[] => [
      ...(own ? [{ host: own, added: null }] : []),
      ...Object.entries(saved).map(([host, added]) => ({ host, added })),
    ],
    allow(host: string) {
      if (!Object.hasOwn(saved, host)) write({ ...saved, [host]: Date.now() });
    },
    forget(host: string) {
      write(Object.fromEntries(Object.entries(saved).filter(([name]) => name !== host)));
    },
  };
};
export type Addresses = ReturnType<typeof createAddresses>;
