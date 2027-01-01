import type { Check } from './types.ts';

export const writable: Check = {
  id: 'writable',
  weight: 98,
  run: (_, { closed, refusal }) => {
    if (closed)
      return {
        ...{ icon: 'branch', name: 'Change', value: 'Git not connected', note: closed },
        ...{ result: 'look', needs: ['git'], verdict: 'Git is not connected' },
      };
    if (!refusal) return undefined;
    return {
      ...{ icon: 'lock', name: 'Change', value: 'Not possible', note: refusal },
      ...{ result: 'stop', verdict: 'Cannot be changed from here' },
    };
  },
};
