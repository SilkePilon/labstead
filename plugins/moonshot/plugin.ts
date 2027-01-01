import { defineModels, regionOf } from '../_models/define.ts';
import known from '../_models/known/moonshot.ts';

export default defineModels({
  id: 'moonshot',
  name: 'Kimi',
  what: 'AI models by Moonshot AI',
  logo: 'kimi-ai',
  popular: 6,
  reach: ['api.moonshot.ai', 'api.moonshot.cn'],
  address: 'https://{region}/v1',
  after: {
    region: regionOf(
      { 'api.moonshot.ai': 'International', 'api.moonshot.cn': 'China' },
      'A key of one region does not work in the other',
    ),
  },
  example: 'sk-…',
  guide: {
    steps: [
      'Open *API Keys* on the Kimi API Platform',
      'Create an API Key and copy it',
      'Add a balance. Without it there are no answers',
    ],
    url: 'https://platform.kimi.ai/console/api-keys',
    docs: 'https://platform.kimi.ai/docs/get-your-api-key',
    why: 'Billed by Moonshot AI. A membership of Kimi does not include it',
  },
  known,
  never: /^(kimi-k2|moonshot-v1|kimi-latest)/,
  body: { reasoning_effort: 'low', max_tokens: 16_000 },
});
