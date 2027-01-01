import { defineModels, listed, secondsOf } from '../_models/define.ts';
import known from '../_models/known/cerebras.ts';

interface Model {
  id: string;
  name?: string;
  created?: number;
  deprecated?: boolean;
  preview?: boolean;
  pricing?: { prompt?: string; completion?: string };
  capabilities?: { tools?: boolean; function_calling?: boolean };
}
const MILLION = 1e6;
const priceOf = ({ pricing }: Model) => {
  const [input, output] = [Number(pricing?.prompt) * MILLION, Number(pricing?.completion) * MILLION];
  return output > 0 && input >= 0 ? { price: { input, output, cached: input } } : {};
};

export default defineModels({
  id: 'cerebras',
  name: 'Cerebras',
  what: 'Open AI models with very fast answers',
  logo: 'cerebras',
  popular: 5,
  reach: ['api.cerebras.ai'],
  address: 'https://api.cerebras.ai/v1',
  example: 'csk-…',
  guide: {
    steps: [
      'Open *API Keys* in the Cloud Console of Cerebras',
      'Select *Generate API Key* and enter a name',
      'Copy the key',
    ],
    url: 'https://cloud.cerebras.ai',
    open: 'Open console',
    docs: 'https://inference-docs.cerebras.ai/console/api-keys',
  },
  known,
  thinking: 'reasoning',
  offers: async (lab, address) => {
    const allowed = await listed(lab, address);
    const { data = [] } = await lab
      .get<{ data?: Model[] }>('https://api.cerebras.ai/public/v1/models')
      .catch(() => ({ data: [] }));
    return allowed.map((offer) => {
      const facts = data.find(({ id }) => id === offer.id);
      if (!facts) return offer;
      const { name, created, deprecated, preview, capabilities = {} } = facts;
      return {
        id: offer.id,
        ...(name ? { name } : {}),
        since: known.models[offer.id] ? undefined : secondsOf(created),
        tools: Boolean(capabilities.tools ?? capabilities.function_calling),
        ...(deprecated ? { old: true } : {}),
        ...(preview ? { early: true } : {}),
        ...priceOf(facts),
      };
    });
  },
});
