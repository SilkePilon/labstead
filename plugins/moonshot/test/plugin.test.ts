import { checkService, rows } from '../../_models/test/service.ts';

const models = rows('kimi-k3.2-flash', 'kimi-k3.1-pro-highspeed', 'kimi-k3.1-pro', 'kimi-k2.6', 'moonshot-v1-8k');
const offered = ['kimi-k3.1-pro', 'kimi-k3.1-pro-highspeed', 'kimi-k3.2-flash'];
const common = { id: 'moonshot', name: 'Kimi', models, offered, asked: 'kimi-k3.2-flash' };

checkService({
  ...common,
  list: 'https://api.moonshot.ai/v1/models',
  chat: 'https://api.moonshot.ai/v1/chat/completions',
  prices: { 'kimi-k3.1-pro': { input: 2, output: 10, cached: 0.2, estimate: true } },
});
checkService({
  ...common,
  fields: { region: 'api.moonshot.cn' },
  list: 'https://api.moonshot.cn/v1/models',
  chat: 'https://api.moonshot.cn/v1/chat/completions',
});
