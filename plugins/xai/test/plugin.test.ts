import { checkService } from '../../_models/test/service.ts';

checkService({
  id: 'xai',
  name: 'Grok',
  list: 'https://api.x.ai/v1/models',
  chat: 'https://api.x.ai/v1/chat/completions',
  models: {
    data: [
      {
        id: 'grok-4.7',
        created: 1789948800,
        prompt_text_token_price: 20000,
        cached_prompt_text_token_price: 5000,
        completion_text_token_price: 60000,
      },
      {
        id: 'grok-4.3',
        created: 1776384000,
        prompt_text_token_price: 12500,
        cached_prompt_text_token_price: 2000,
        completion_text_token_price: 25000,
      },
      { id: 'grok-4.20-multi-agent-0309', prompt_text_token_price: 12500, completion_text_token_price: 25000 },
      { id: 'grok-imagine-image', image_price: 200000000 },
    ],
  },
  offered: ['grok-4.7', 'grok-4.3'],
  asked: 'grok-4.3',
  prices: { 'grok-4.7': { input: 2, output: 6, cached: 0.5 } },
});
