import { defineModels } from '../_models/define.ts';
import known from '../_models/known/perplexity.ts';

interface Model {
  id: string;
  pricing?: { input: number; output: number; cache_read?: number; unit?: string };
}

export default defineModels({
  id: 'perplexity',
  name: 'Perplexity',
  what: 'Models of several makers with one key',
  about: 'Answers questions through the Agent API of Perplexity. Its models for searching cannot use tools.',
  logo: 'perplexity',
  popular: 10,
  reach: ['api.perplexity.ai'],
  api: 'openai',
  address: 'https://api.perplexity.ai/v1',
  example: 'pplx-…',
  guide: {
    steps: [
      'Create a project in the Perplexity console, when there is none',
      'Open *API Keys* of the project and generate a key',
      'Copy the key. It is only shown once',
    ],
    url: 'https://console.perplexity.ai/project/keys',
    docs: 'https://docs.perplexity.ai/docs/admin/api-key-management',
    why: 'Billed by Perplexity. A Pro subscription does not include it',
  },
  known,
  never: /^google\//,
  offers: async (lab, address) => {
    const { data = [] } = await lab.get<{ data?: Model[] }>(`${address}/models`);
    return data.map(({ id, pricing }) => ({
      id,
      ...(pricing && (pricing.unit ?? 'usd_per_1m_tokens') === 'usd_per_1m_tokens'
        ? {
            price: {
              input: pricing.input,
              output: pricing.output,
              ...(pricing.cache_read === undefined ? {} : { cached: pricing.cache_read }),
            },
          }
        : {}),
    }));
  },
});
