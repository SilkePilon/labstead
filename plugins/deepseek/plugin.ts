import { defineModels } from '../_models/define.ts';
import known from '../_models/known/deepseek.ts';

export default defineModels({
  id: 'deepseek',
  name: 'DeepSeek',
  what: 'Low-cost AI models by DeepSeek',
  logo: 'deepseek',
  popular: 13,
  reach: ['api.deepseek.com'],
  address: 'https://api.deepseek.com',
  example: 'sk-…',
  guide: {
    steps: [
      'Open *API keys* on the DeepSeek platform',
      'Create an API key and enter a name',
      'Copy the key. It is only shown once',
      'Open *Top up* and add a balance. Without it there are no answers',
    ],
    url: 'https://platform.deepseek.com/api_keys',
    docs: 'https://api-docs.deepseek.com/',
    why: 'Billed by DeepSeek. Questions are processed in China',
  },
  known,
  body: { thinking: { type: 'disabled' } },
});
