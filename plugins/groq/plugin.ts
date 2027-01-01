import { defineModels, secondsOf } from '../_models/define.ts';
import known from '../_models/known/groq.ts';

interface Model {
  id: string;
  created?: number;
  active?: boolean;
}

export default defineModels({
  id: 'groq',
  name: 'Groq',
  what: 'Open AI models with very fast answers',
  logo: 'groq',
  popular: 14,
  reach: ['api.groq.com'],
  address: 'https://api.groq.com/openai/v1',
  example: 'gsk_…',
  guide: {
    steps: [
      'Open *API Keys* in the Groq console',
      'Create an API key and enter a name',
      'Copy the key. It is only shown once',
    ],
    url: 'https://console.groq.com/keys',
    docs: 'https://console.groq.com/docs/quickstart',
    why: 'Billed by Groq. Without a plan there are limits per minute and per day',
  },
  known,
  never: /compound/,
  thinking: 'reasoning',
  offers: async (lab, address) => {
    const { data = [] } = await lab.get<{ data?: Model[] }>(`${address}/models`);
    return data.filter(({ active }) => active !== false).map(({ id, created }) => ({ id, since: secondsOf(created) }));
  },
});
