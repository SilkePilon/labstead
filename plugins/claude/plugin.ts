import { definePlugin, number } from '@labstead/sdk';

const CHEAP = 'claude-haiku-5-5';

export default definePlugin({
  id: 'claude',
  name: 'Claude',
  what: 'AI assistant by Anthropic',
  about: 'Answers questions, investigates outages and makes widgets within its permissions.',
  group: 'Assistant',
  popular: 63,
  logo: 'claude-ai',
  reach: ['api.anthropic.com'],
  connect: {
    fields: { key: { type: 'secret', label: 'API key', example: 'sk-ant-…' } },
    headers: { 'x-api-key': '{key}', 'anthropic-version': '2023-06-01' },
    guide: {
      get: 'Get API key',
      steps: [
        'Open *API keys* in the Claude Console',
        'Select *Create key* and enter a name',
        'Copy the key. It is only shown once',
      ],
      access: 'AI requests',
      why: 'Billed by Anthropic. A Claude subscription does not include it',
      open: { label: 'Open API keys', url: 'https://platform.claude.com/keys/api-keys' },
      docs: 'https://platform.claude.com/docs/en/get-api-key',
    },
    test: async (lab) => {
      await lab.post('https://api.anthropic.com/v1/messages', {
        model: CHEAP,
        max_tokens: 16,
        messages: [{ role: 'user', content: 'Reply with ok' }],
      });
      return { name: 'Claude' };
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
  assistant: { api: 'anthropic', models: 'list', paid: true },
});
