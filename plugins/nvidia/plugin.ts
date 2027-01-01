import { defineModels, listed } from '../_models/define.ts';
import known from '../_models/known/nvidia.ts';

export default defineModels({
  id: 'nvidia',
  name: 'NVIDIA',
  what: 'Open AI models on the computers of NVIDIA',
  logo: 'nvidia',
  popular: 7,
  reach: ['integrate.api.nvidia.com'],
  address: 'https://integrate.api.nvidia.com/v1',
  example: 'nvapi-…',
  guide: {
    steps: [
      'Open a model on build.nvidia.com and sign in',
      'Select *Get API Key*',
      'Select *Copy Key* in the window with the new key',
    ],
    url: 'https://build.nvidia.com/models',
    open: 'Open models',
    docs: 'https://docs.api.nvidia.com/nim/docs/api-quickstart',
    why: 'Free to try, with a limit per minute',
  },
  known,
  strict: true,
  thinking: 'none',
  offers: async (lab, address) =>
    (await listed(lab, address)).map(({ id }) => ({ id, price: { input: 0, output: 0, estimate: true } })),
});
