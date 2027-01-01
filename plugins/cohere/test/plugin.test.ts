import { checkService } from '../../_models/test/service.ts';

checkService({
  id: 'cohere',
  name: 'Cohere',
  list: 'https://api.cohere.com/v1/models',
  chat: 'https://api.cohere.ai/compatibility/v1/chat/completions',
  models: {
    models: [
      { name: 'command-a-03-2025', endpoints: ['chat'] },
      { name: 'command-a-plus-05-2026', endpoints: ['chat'] },
      { name: 'command-r7b-12-2024', endpoints: ['chat'] },
      { name: 'command-a-translate-08-2025', endpoints: ['chat'] },
      { name: 'command-light', endpoints: ['chat'], is_deprecated: true },
      { name: 'mine-1', endpoints: ['chat'], finetuned: true },
    ],
  },
  offered: ['command-a-plus-05-2026', 'command-a-03-2025', 'command-r7b-12-2024'],
  asked: 'command-r7b-12-2024',
  prices: { 'command-a-plus-05-2026': undefined },
  empty: { models: [] },
});
