import { definePlugin, number } from '@labstead/sdk';

const HOST = 'https://api.openai.com/v1';
const text = /^gpt-[\d.]+[a-z-]*$/;
const other = /audio|realtime|image|tts|transcribe|search|live|codex|instruct/;
const light = /nano|mini|luna/;
export const cheapest = (ids: string[]) => {
  const fit = ids.filter((id) => text.test(id) && !other.test(id));
  return fit.find((id) => light.test(id)) ?? fit[0];
};

export default definePlugin({
  id: 'openai',
  name: 'OpenAI',
  what: 'AI assistant by OpenAI',
  about: 'Answers questions, investigates outages and makes widgets within its permissions.',
  group: 'Assistant',
  popular: 38,
  logo: 'openai',
  reach: ['api.openai.com'],
  connect: {
    fields: { key: { type: 'secret', label: 'API key', example: 'sk-…' } },
    headers: { Authorization: 'Bearer {key}' },
    guide: {
      get: 'Get API key',
      steps: [
        'Open *API keys* in the OpenAI dashboard',
        'Create an API key and enter a name',
        'Copy the key. It is only shown once',
      ],
      access: 'AI requests',
      why: 'Billed by OpenAI. A ChatGPT subscription does not include it',
      open: { label: 'Open API keys', url: 'https://platform.openai.com/api-keys' },
      docs: 'https://developers.openai.com/api/docs/quickstart',
    },
    test: async (lab) => {
      const { data } = await lab.get<{ data: { id: string; created: number }[] }>(`${HOST}/models`);
      const model = cheapest(data.sort((a, b) => b.created - a.created).map(({ id }) => id));
      if (!model) throw new Error('This key has no access to a model for text');
      await lab.post(`${HOST}/responses`, { model, input: 'Reply with ok', max_output_tokens: 16, store: false });
      return { name: 'OpenAI' };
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
  assistant: { api: 'openai', models: 'list', paid: true },
});
