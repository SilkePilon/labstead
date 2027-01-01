import { defineModels, regionOf } from '../_models/define.ts';
import known from '../_models/known/minimax.ts';

export default defineModels({
  id: 'minimax',
  name: 'MiniMax',
  what: 'AI models by MiniMax',
  logo: 'minimax',
  popular: 5,
  reach: ['api.minimax.io', 'api.minimax.cn'],
  address: 'https://{region}/v1',
  after: {
    region: regionOf(
      { 'api.minimax.io': 'International', 'api.minimax.cn': 'China' },
      'A key of one region does not work in the other',
    ),
  },
  guide: {
    steps: [
      'Open *API Keys* on the MiniMax platform',
      'Select *Create new secret key*',
      'Copy the key',
      'Open *Billing*, then *Balance*, and top up',
    ],
    url: 'https://platform.minimax.io/user-center/basic-information/interface-key',
    docs: 'https://platform.minimax.io/docs/guides/quickstart-preparation',
  },
  known,
  body: { reasoning_effort: 'low', max_tokens: 16_000 },
});
