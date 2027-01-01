import { checkService, rows } from '../../_models/test/service.ts';

const facts = (id: string, prompt: string, completion: string, more = {}) => ({
  id,
  created: 1786000000,
  pricing: { prompt, completion },
  capabilities: { tools: true },
  deprecated: false,
  preview: false,
  ...more,
});

checkService({
  id: 'cerebras',
  name: 'Cerebras',
  list: 'https://api.cerebras.ai/v1/models',
  chat: 'https://api.cerebras.ai/v1/chat/completions',
  models: rows('gpt-oss-120b', 'qwen-3.8-27b', 'new-model-1', 'plain-1', 'old-1'),
  more: {
    'GET https://api.cerebras.ai/public/v1/models': {
      object: 'list',
      data: [
        facts('gpt-oss-120b', '0.00000035', '0.00000075'),
        facts('qwen-3.8-27b', '0.00000099', '0.00000149', { preview: true }),
        facts('plain-1', '0.0000001', '0.0000001', { capabilities: { tools: false } }),
        facts('old-1', '0.0000001', '0.0000001', { deprecated: true }),
      ],
    },
  },
  offered: ['gpt-oss-120b', 'new-model-1', 'qwen-3.8-27b'],
  asked: 'gpt-oss-120b',
  prices: { 'gpt-oss-120b': { input: 0.35, output: 0.75, cached: 0.35 }, 'new-model-1': undefined },
});
