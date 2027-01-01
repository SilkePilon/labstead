import { defineModels } from '../_models/define.ts';
import known from '../_models/known/cohere.ts';

interface Model {
  name?: string;
  is_deprecated?: boolean;
  finetuned?: boolean;
}

export default defineModels({
  id: 'cohere',
  name: 'Cohere',
  what: 'AI models by Cohere, with a free trial key',
  logo: 'cohere',
  popular: 4,
  reach: ['api.cohere.com', 'api.cohere.ai'],
  address: 'https://api.cohere.ai/compatibility/v1',
  guide: {
    steps: ['Open *API keys* in the dashboard of Cohere', 'Create a trial key or a production key', 'Copy the key'],
    url: 'https://dashboard.cohere.com/api-keys',
    docs: 'https://docs.cohere.com/docs/rate-limits',
    why: 'A trial key is free, with at most 1,000 requests per month',
  },
  known,
  never: /vision|aya/,
  thinking: 'none',
  body: { stream_options: null },
  offers: async (lab) => {
    const { models = [] } = await lab.get<{ models?: Model[] }>('https://api.cohere.com/v1/models', {
      query: { endpoint: 'chat', page_size: 1000 },
    });
    return models.flatMap(({ name, is_deprecated: old, finetuned }) =>
      name && !finetuned ? [{ id: name, ...(old ? { old: true } : {}) }] : [],
    );
  },
});
