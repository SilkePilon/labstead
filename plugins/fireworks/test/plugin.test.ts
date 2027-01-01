import { checkService } from '../../_models/test/service.ts';

const at = (name: string) => `accounts/fireworks/models/${name}`;
const model = (name: string, more = {}) => ({ name: at(name), displayName: name, supportsTools: true, ...more });

checkService({
  id: 'fireworks',
  name: 'Fireworks AI',
  list: 'https://api.fireworks.ai/v1/accounts/fireworks/models',
  chat: 'https://api.fireworks.ai/inference/v1/chat/completions',
  models: {
    models: [
      model('kimi-k3p1-pro', { createTime: '2026-10-23T00:00:00Z' }),
      model('glm-5p3-flash', { createTime: '2026-08-26T00:00:00Z' }),
      model('plain', { supportsTools: false }),
      model('gone', { deprecationDate: { year: 2026, month: 5, day: 1 } }),
    ],
    nextPageToken: '',
  },
  offered: [at('kimi-k3p1-pro'), at('glm-5p3-flash')],
  asked: at('glm-5p3-flash'),
  prices: { [at('glm-5p3-flash')]: { input: 0.15, output: 0.5, cached: 0.03, estimate: true } },
  empty: {},
});
