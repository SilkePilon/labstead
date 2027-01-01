import { HttpError } from '@labstead/sdk';
import { defineHome, toolQuestion } from '../_models/home.ts';

interface Model {
  id: string;
  max_model_len?: number | null;
  parent?: string | null;
}

export default defineHome({
  id: 'vllm',
  name: 'vLLM',
  what: 'AI models on a server with graphics cards',
  logo: 'vllm',
  popular: 8,
  finds: {
    images: ['vllm/vllm-openai'],
    charts: ['vllm', 'vllm-stack'],
    port: 8000,
    probe: { path: '/v1/models', contains: '"owned_by":"vllm"' },
    unlock: [{ field: 'key', env: 'VLLM_API_KEY' }],
  },
  example: 'http://192.0.2.10:8000',
  key: { what: 'Only when vLLM was started with one' },
  guide: {
    get: 'Set up vLLM',
    steps: [
      'Start vLLM with *--enable-auto-tool-choice*',
      'Add *--tool-call-parser* with the parser for the model',
      'Enter the address, and the key when vLLM has one',
    ],
    docs: 'https://docs.vllm.ai/en/latest/features/tool_calling.html',
  },
  none: 'vLLM has no model',
  models: async (lab) => {
    const { data = [] } = await lab.get<{ data?: Model[] }>('/v1/models');
    return data.map(({ id, max_model_len: context }) => ({ id, ...(context ? { context } : {}) }));
  },
  version: async (lab) => (await lab.get<{ version?: string }>('/version')).version,
  proof: async (lab, { id }) => {
    try {
      await lab.post('/v1/chat/completions', toolQuestion(id));
    } catch (error) {
      if (
        error instanceof HttpError &&
        error.status === 400 &&
        /enable-auto-tool-choice|tool-call-parser/.test(error.text)
      )
        throw new Error('vLLM cannot use tools yet. Start it with --enable-auto-tool-choice and --tool-call-parser');
      throw error;
    }
  },
});
