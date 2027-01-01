import { defineModels, secondsOf } from '../_models/define.ts';
import known from '../_models/known/mistral.ts';

interface Model {
  id: string;
  name?: string | null;
  created?: number;
  deprecation?: string | null;
  aliases?: string[];
  capabilities: { completion_chat?: boolean; function_calling?: boolean };
}

export default defineModels({
  id: 'mistral',
  name: 'Mistral',
  what: 'AI models by Mistral, from Europe',
  logo: 'mistral-ai',
  popular: 15,
  reach: ['api.mistral.ai'],
  address: 'https://api.mistral.ai/v1',
  guide: {
    steps: [
      'Open *API Keys* in Mistral Studio and select *New key*',
      'Enter a *Name* and set an *Expiration* date',
      'Choose *Shared connectors only*, then create the key',
      'Copy the key. It is only shown once',
    ],
    url: 'https://console.mistral.ai/api-keys',
    docs: 'https://docs.mistral.ai/getting-started/quickstarts/studio/activate-and-generate-api-key',
  },
  known,
  own: /^(mistral|ministral|magistral|devstral)/,
  thinking: 'chunks',
  body: { stream_options: null },
  offers: async (lab, address) => {
    const { data = [] } = await lab.get<{ data?: Model[] }>(`${address}/models`);
    const latest = new Set(data.filter(({ id }) => id.endsWith('-latest')).flatMap(({ aliases = [] }) => aliases));
    return data
      .filter(({ id }) => id.endsWith('-latest') || !latest.has(id))
      .map(({ id, created, deprecation, capabilities }) => ({
        id,
        since: known.models[id] ? undefined : secondsOf(created),
        tools: Boolean(capabilities.completion_chat && capabilities.function_calling),
        ...(deprecation ? { old: true } : {}),
      }));
  },
});
