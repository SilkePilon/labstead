import { defineModels, secondsOf } from '../_models/define.ts';

interface Maker {
  status?: string;
  supports_tools?: boolean;
  pricing?: { input?: number; output?: number };
}
interface Model {
  id: string;
  created?: number;
  providers?: Maker[];
}
const highest = (values: (number | undefined)[]) =>
  values.every((value) => value !== undefined) ? Math.max(...(values as number[])) : undefined;

export default defineModels({
  id: 'huggingface',
  name: 'Hugging Face',
  what: 'Open AI models of many providers with one token',
  logo: 'hugging-face',
  popular: 8,
  reach: ['router.huggingface.co'],
  address: 'https://router.huggingface.co/v1',
  example: 'hf_…',
  guide: {
    get: 'Get access token',
    steps: [
      'Open the page for a new token. The right permission is chosen already',
      'Enter a name and create the token',
      'Copy the token. It is only shown once',
    ],
    url: 'https://huggingface.co/settings/tokens/new?ownUserPermissions=inference.serverless.write&tokenType=fineGrained',
    open: 'Open new token',
    docs: 'https://huggingface.co/docs/inference-providers/index',
    access: 'Calls to Inference Providers',
    why: 'Billed by Hugging Face, at the price of the provider',
  },
  thinking: 'reasoning',
  offers: async (lab, address) => {
    const { data = [] } = await lab.get<{ data?: Model[] }>(`${address}/models`);
    return data.map(({ id, created, providers = [] }) => {
      const ready = providers.filter(({ status, supports_tools: tools }) => tools && (status ?? 'live') === 'live');
      const input = highest(ready.map(({ pricing }) => pricing?.input));
      const output = highest(ready.map(({ pricing }) => pricing?.output));
      return {
        id,
        since: secondsOf(created),
        tools: ready.length > 0,
        ...(ready.length && input !== undefined && output !== undefined
          ? { price: { input, output, estimate: true } }
          : {}),
      };
    });
  },
});
