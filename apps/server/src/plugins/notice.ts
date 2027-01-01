import type { ChangedTrust } from '@labstead/protocol';
import type { Value } from '@labstead/sandbox';
import { HostError } from '@labstead/sdk/runtime';
import { isStream } from './runner.ts';

export function readChange(error: unknown): ChangedTrust | undefined {
  if (!(error instanceof HostError) || error.code !== 'changed') return undefined;
  const { place, before, now } = error.details ?? {};
  if (typeof place !== 'string' || typeof before !== 'string' || typeof now !== 'string') return undefined;
  return { kind: now.startsWith('SHA256:') ? 'ssh' : 'certificate', place, before, now };
}

export function overhear(value: Value, translate: (error: unknown) => unknown): Value {
  if (!isStream(value)) return value;
  return {
    [Symbol.asyncIterator]() {
      const reading = value[Symbol.asyncIterator]();
      return {
        next: () =>
          reading.next().catch((error: unknown) => {
            throw translate(error);
          }),
        return: async () => (await reading.return?.()) ?? { done: true, value: undefined },
      };
    },
  };
}
