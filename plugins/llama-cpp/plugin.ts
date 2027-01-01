import { defineHome } from '../_models/home.ts';

interface Model {
  id: string;
  architecture?: { output_modalities?: string[] };
  meta?: { n_ctx?: number; size?: number } | null;
}
interface Props {
  default_generation_settings?: { n_ctx?: number };
  chat_template_caps?: { supports_tools?: boolean; supports_tool_calls?: boolean };
  build_info?: string;
}

export default defineHome({
  id: 'llama-cpp',
  name: 'llama.cpp',
  what: 'AI models on llama-server',
  logo: 'llama-cpp',
  popular: 14,
  finds: {
    images: ['ggml-org/llama.cpp', 'ggerganov/llama.cpp'],
    port: 8080,
    probe: { path: '/health', header: 'server: llama.cpp' },
    unlock: [{ field: 'key', env: 'LLAMA_API_KEY' }],
  },
  example: 'http://192.0.2.10:8080',
  key: { what: 'Only when llama-server was started with one' },
  guide: {
    get: 'Set up llama-server',
    steps: [
      'Start llama-server with *--host* `0.0.0.0`, so other machines can reach it',
      'Set *--ctx-size* to `16384` or more',
      'Choose a model that can use tools',
    ],
    commands: [
      {
        label: 'Start the server',
        text: 'llama-server -hf unsloth/Qwen3.5-9B-GGUF --host 0.0.0.0 --ctx-size 16384 --parallel 1',
        what: 'Downloads the model at the first start',
      },
    ],
    docs: 'https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md',
  },
  api: { effort: 'none' },
  none: 'llama-server has no model that can use tools',
  models: async (lab) => {
    const { data = [] } = await lab.get<{ data?: Model[] }>('/v1/models');
    const talking = data.filter(({ architecture }) => architecture?.output_modalities?.includes('text') ?? true);
    const [only] = talking;
    if (talking.length !== 1 || !only?.meta)
      return talking.map(({ id, meta }) => ({ id, ...(meta?.size ? { size: meta.size } : {}) }));
    const { chat_template_caps: can, default_generation_settings: set } = await lab.get<Props>('/props');
    if (can?.supports_tools === false && can.supports_tool_calls === false) return [];
    const context = set?.n_ctx ?? only.meta.n_ctx;
    return [{ id: only.id, ...(only.meta.size ? { size: only.meta.size } : {}), ...(context ? { context } : {}) }];
  },
});
