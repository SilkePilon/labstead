import { checkService } from '../../_models/test/service.ts';

checkService({
  id: 'together',
  name: 'Together AI',
  list: 'https://api.together.ai/v1/models',
  chat: 'https://api.together.ai/v1/chat/completions',
  models: [
    { id: 'moonshotai/Kimi-K3.1-Pro', type: 'chat', created: 1792713600, pricing: { input: 2, output: 10 } },
    { id: 'zai-org/GLM-5.3-Flash', type: 'chat', created: 1787702400, pricing: { input: 0.15, output: 0.5 } },
    { id: 'someone/Dedicated-Only', type: 'chat', pricing: { input: 0, output: 0 } },
    { id: 'openai/whisper-large-v3', type: 'audio', pricing: { input: 0.27, output: 0.85 } },
  ],
  offered: ['moonshotai/Kimi-K3.1-Pro', 'zai-org/GLM-5.3-Flash'],
  asked: 'zai-org/GLM-5.3-Flash',
  prices: { 'moonshotai/Kimi-K3.1-Pro': { input: 2, output: 10 } },
  empty: [],
});
