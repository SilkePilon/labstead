import { HttpError } from '@labstead/sdk';
import { defineModels, listed, regionOf } from '../_models/define.ts';
import known from '../_models/known/zai.ts';

export default defineModels({
  id: 'zai',
  name: 'Z.ai',
  what: 'GLM, the AI models by Z.ai',
  logo: 'z-ai',
  popular: 6,
  reach: ['api.z.ai', 'open.bigmodel.cn'],
  address: 'https://{region}/api/paas/v4',
  after: {
    region: regionOf(
      { 'api.z.ai': 'International', 'open.bigmodel.cn': 'China' },
      'A key of one region does not work in the other',
    ),
  },
  guide: {
    steps: [
      'Open *API Keys* on Z.ai and create a *Standard API Key*',
      'Copy the key',
      'Add a balance. A GLM Coding Plan does not work here',
    ],
    url: 'https://z.ai/manage-apikey/apikey-list',
    docs: 'https://docs.z.ai/guides/overview/quick-start',
  },
  known,
  never: /^glm-([1-4]|5($|-|v|\.[01]))/,
  body: { reasoning_effort: 'low', max_tokens: 16_000 },
  offers: (lab, address) =>
    listed(lab, address).catch((error: unknown) => {
      if (error instanceof HttpError && error.status === 404) return Object.keys(known.models).map((id) => ({ id }));
      throw error;
    }),
});
