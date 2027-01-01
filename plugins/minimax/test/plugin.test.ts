import { checkService, rows } from '../../_models/test/service.ts';

checkService({
  id: 'minimax',
  name: 'MiniMax',
  list: 'https://api.minimax.io/v1/models',
  chat: 'https://api.minimax.io/v1/chat/completions',
  models: rows('MiniMax-M4', 'MiniMax-M4-Highspeed', 'MiniMax-M3.1-Flash', 'DeepSeek-Flash', 'MiniMax-M2.7'),
  offered: ['MiniMax-M4', 'MiniMax-M4-Highspeed', 'DeepSeek-Flash', 'MiniMax-M3.1-Flash'],
  asked: 'DeepSeek-Flash',
  prices: { 'MiniMax-M4': { input: 0.8, output: 3.1, cached: 0.05, estimate: true } },
});
