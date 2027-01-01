import { definePlugin, number } from '@labstead/sdk';

interface Key {
  data: { label?: string; limit_remaining: number | null };
}

export default definePlugin({
  id: 'openrouter',
  name: 'OpenRouter',
  what: 'Hundreds of AI models with one key',
  about: 'Answers questions with a model of choice. Prices come from OpenRouter, so the costs are exact.',
  group: 'Assistant',
  popular: 24,
  logo: 'open-router',
  reach: ['openrouter.ai'],
  connect: {
    fields: { key: { type: 'secret', label: 'API key', example: 'sk-or-…' } },
    headers: { Authorization: 'Bearer {key}' },
    guide: {
      get: 'Get API key',
      steps: [
        'Open *API keys* on OpenRouter',
        'Select *Create* and enter a name. A credit limit is optional',
        'Copy the key. It is only shown once',
      ],
      access: 'AI requests',
      why: 'Billed by OpenRouter',
      open: { label: 'Open API keys', url: 'https://openrouter.ai/settings/keys' },
      docs: 'https://openrouter.ai/docs/quickstart',
    },
    test: async (lab) => {
      const { data } = await lab.get<Key>('https://openrouter.ai/api/v1/key');
      if (data.limit_remaining !== null && data.limit_remaining <= 0)
        throw new Error('The credit limit of this key is reached');
      return {
        name: 'OpenRouter',
        ...(data.limit_remaining === null ? {} : { about: `$${data.limit_remaining.toFixed(2)} left on this key` }),
      };
    },
  },
  settings: {
    limit: number({
      optional: true,
      label: 'Monthly limit',
      unit: 'USD',
      min: 0,
      what: 'No more questions this month after this amount',
    }),
  },
  assistant: {
    api: 'openai-compatible',
    address: 'https://openrouter.ai/api/v1',
    models: 'list',
    paid: true,
  },
});
