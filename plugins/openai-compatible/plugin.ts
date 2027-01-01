import { definePlugin, flag, number } from '@labstead/sdk';

export const baseOf = (address: string) => (/^https?:\/\/[^/]+\/?$/.test(address) ? '/v1' : '');

export default definePlugin({
  id: 'openai-compatible',
  name: 'Custom',
  what: 'Any AI service that works like OpenAI',
  about: 'Connects an AI service or a server at home without an own plugin, by its address.',
  group: 'Assistant',
  icon: 'link',
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'https://api.example.com/v1' },
      key: { type: 'secret', label: 'API key', optional: true },
      model: { type: 'text', label: 'Model', optional: true, what: 'Only when the service has no list of models' },
    },
    headers: { Authorization: 'Bearer {key}' },
    guide: {
      get: 'Get address and key',
      steps: [
        'Look up the address of the API. It often ends with `/v1`',
        'Create an API key there, when the service asks for one',
      ],
      access: 'AI requests',
      why: 'The model has to support tools',
      docs: 'https://ai-sdk.dev/providers/openai-compatible-providers',
    },
    test: async (lab) => {
      const base = baseOf(lab.config.address);
      const listed = lab.config.model ? undefined : await lab.get<{ data: { id: string }[] }>(`${base}/models`);
      const model = lab.config.model ?? listed?.data[0]?.id;
      if (!model) throw new Error('The service has no models');
      if (lab.config.model)
        await lab.post(`${base}/chat/completions`, {
          model,
          max_tokens: 16,
          messages: [{ role: 'user', content: 'Reply with ok' }],
        });
      return { about: listed ? `${listed.data.length} models` : model };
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
    paid: flag({ default: true, label: 'Paid service', what: 'Off for a server at home, so nothing counts as costs' }),
  },
  assistant: {
    api: 'openai-compatible',
    models: 'list',
    paid: true,
    list: async (lab) =>
      lab.config.model ? [{ id: lab.config.model, name: lab.config.model, for: 'chat' as const }] : undefined,
  },
});
