import { checkService } from '../../_models/test/service.ts';

const pricing = (input: number, output: number, cache_read: number) => ({
  input,
  output,
  cache_read,
  unit: 'usd_per_1m_tokens',
});

checkService({
  id: 'perplexity',
  name: 'Perplexity',
  list: 'https://api.perplexity.ai/v1/models',
  chat: 'https://api.perplexity.ai/v1/responses',
  models: {
    data: [
      { id: 'openai/gpt-6.3-astra', pricing: pricing(8, 40, 0.4) },
      { id: 'anthropic/claude-sonnet-5-6', pricing: pricing(2, 10, 0.1) },
      { id: 'google/gemini-4-neon', pricing: pricing(3, 15, 0.15) },
      { id: 'openai/gpt-6-luna', pricing: pricing(0.1, 0.5, 0.01) },
    ],
  },
  offered: ['anthropic/claude-sonnet-5-6', 'openai/gpt-6.3-astra', 'openai/gpt-6-luna'],
  asked: 'openai/gpt-6-luna',
  prices: { 'anthropic/claude-sonnet-5-6': { input: 2, output: 10, cached: 0.1 } },
});
