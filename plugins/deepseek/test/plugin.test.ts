import { checkService, rows } from '../../_models/test/service.ts';

checkService({
  id: 'deepseek',
  name: 'DeepSeek',
  list: 'https://api.deepseek.com/models',
  chat: 'https://api.deepseek.com/chat/completions',
  models: rows('deepseek-flash', 'deepseek-v4-pro'),
  offered: ['deepseek-v4-pro', 'deepseek-flash'],
  asked: 'deepseek-flash',
  prices: { 'deepseek-flash': { input: 0.3, output: 1.2, cached: 0.006, estimate: true } },
});
