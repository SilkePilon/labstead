import { defineModels, secondsOf } from '../_models/define.ts';
import known from '../_models/known/xai.ts';

const CENTS_PER_100_MILLION = 10_000;
interface Model {
  id: string;
  created?: number;
  prompt_text_token_price?: number | null;
  cached_prompt_text_token_price?: number | null;
  completion_text_token_price?: number | null;
}

export default defineModels({
  id: 'xai',
  name: 'Grok',
  what: 'AI assistant by xAI',
  logo: 'grok',
  popular: 11,
  reach: ['api.x.ai'],
  address: 'https://api.x.ai/v1',
  example: 'xai-…',
  guide: {
    steps: [
      'Open *API Keys* in the console of xAI',
      'Create an API key and enter a name',
      'Copy the key',
      'Load the account with credits. Without them there are no answers',
    ],
    url: 'https://console.x.ai/team/default/api-keys',
    docs: 'https://docs.x.ai/developers/quickstart',
    why: 'Billed by xAI. A subscription to Grok does not include it',
  },
  known,
  never: /multi-agent/,
  thinking: 'none',
  offers: async (lab, address) => {
    const { data = [] } = await lab.get<{ data?: Model[] }>(`${address}/models`);
    return data.flatMap(
      ({
        id,
        created,
        prompt_text_token_price: input,
        completion_text_token_price: output,
        cached_prompt_text_token_price: cached,
      }) =>
        input && output
          ? [
              {
                id,
                since: known.models[id] ? undefined : secondsOf(created),
                price: {
                  input: input / CENTS_PER_100_MILLION,
                  output: output / CENTS_PER_100_MILLION,
                  ...(cached ? { cached: cached / CENTS_PER_100_MILLION } : {}),
                },
              },
            ]
          : [],
    );
  },
});
