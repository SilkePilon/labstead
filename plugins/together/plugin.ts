import { defineModels, secondsOf } from '../_models/define.ts';
import known from '../_models/known/together.ts';

interface Model {
  id: string;
  type?: string;
  display_name?: string;
  created?: number;
  pricing?: { input?: number; output?: number; cached_input?: number };
}

export default defineModels({
  id: 'together',
  name: 'Together AI',
  what: 'Many open AI models with one key',
  logo: 'together',
  popular: 8,
  reach: ['api.together.ai'],
  address: 'https://api.together.ai/v1',
  guide: {
    steps: [
      'Buy credits first. Without them no key can be created',
      'Open *API keys* of the project and select *Create key*',
      'Enter a *Key name* and select *Create key* again',
      'Copy the key. It is only shown once',
    ],
    url: 'https://api.together.ai/settings/projects/~current/api-keys',
    docs: 'https://docs.together.ai/docs/administration/api-keys',
    why: 'Billed by Together AI',
  },
  known,
  offers: async (lab, address) => {
    const answer = await lab.get<Model[] | { data?: Model[] }>(`${address}/models`);
    return (Array.isArray(answer) ? answer : (answer.data ?? []))
      .filter(({ id, type, pricing }) => (type ?? 'chat') === 'chat' && (known.models[id] || pricing?.output))
      .map(({ id, display_name: name, created, pricing }) => ({
        id,
        ...(name ? { name } : {}),
        since: known.models[id] ? undefined : secondsOf(created),
        ...(pricing?.input && pricing.output
          ? {
              price: {
                input: pricing.input,
                output: pricing.output,
                ...(pricing.cached_input === undefined ? {} : { cached: pricing.cached_input }),
              },
            }
          : {}),
      }));
  },
});
