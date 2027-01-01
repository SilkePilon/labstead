import { limit } from '../_models/define.ts';
import { defineHome } from '../_models/home.ts';

interface Model {
  model_name: string;
  model_info?: {
    mode?: string | null;
    supports_function_calling?: boolean | null;
    input_cost_per_token?: number | null;
    output_cost_per_token?: number | null;
    cache_read_input_token_cost?: number | null;
    max_input_tokens?: number | null;
  };
}
const perMillion = (cost: number) => Number((cost * 1e6).toFixed(6));
const priceOf = ({ model_info: info = {} }: Model) => {
  const { input_cost_per_token: input, output_cost_per_token: output, cache_read_input_token_cost: cached } = info;
  return typeof input === 'number' && typeof output === 'number'
    ? {
        price: {
          input: perMillion(input),
          output: perMillion(output),
          ...(typeof cached === 'number' ? { cached: perMillion(cached) } : {}),
        },
      }
    : {};
};

export default defineHome({
  id: 'litellm',
  name: 'LiteLLM',
  what: 'One address for many AI services',
  about: 'Answers questions with a model behind an own LiteLLM proxy. Prices come from LiteLLM.',
  logo: 'litellm',
  popular: 8,
  finds: {
    images: ['berriai/litellm', 'berriai/litellm-database', 'berriai/litellm-non_root'],
    charts: ['litellm', 'litellm-helm'],
    port: 4000,
    probe: { path: '/health/liveliness', contains: "I'm alive!" },
    unlock: [{ field: 'key', env: 'LITELLM_MASTER_KEY' }],
  },
  example: 'http://192.0.2.10:4000',
  key: { what: 'A virtual key, or the master key' },
  guide: {
    get: 'Get virtual key',
    steps: [
      'Open *Virtual Keys* in the page of LiteLLM',
      'Create a key for the models the assistant may use',
      'Copy the key. It is only shown once',
    ],
    docs: 'https://docs.litellm.ai/docs/proxy/virtual_keys',
    why: 'A virtual key can have its own budget. The master key can do everything',
  },
  api: { paid: true },
  settings: { limit },
  none: 'LiteLLM has no model that can use tools for this key',
  models: async (lab) => {
    const { data = [] } = await lab.get<{ data?: Model[] }>('/model/info');
    const seen = new Set<string>();
    return data
      .filter(({ model_name: name, model_info: info }) => {
        if (seen.has(name) || name.includes('*') || (info?.mode ?? 'chat') !== 'chat') return false;
        seen.add(name);
        return info?.supports_function_calling !== false;
      })
      .map((model) => ({
        id: model.model_name,
        ...(model.model_info?.max_input_tokens ? { context: model.model_info.max_input_tokens } : {}),
        ...priceOf(model),
      }));
  },
});
