import { checkService, saved } from '../../_models/test/service.ts';

checkService({
  id: 'nvidia',
  name: 'NVIDIA',
  list: 'https://integrate.api.nvidia.com/v1/models',
  chat: 'https://integrate.api.nvidia.com/v1/chat/completions',
  models: saved(new URL('fixtures/models.json', import.meta.url)),
  offered: [
    'moonshotai/kimi-k3.1-pro',
    'poolside/laguna-xs-2.1',
    'nvidia/nemotron-3-ultra-550b-a55b',
    'nvidia/nemotron-3.5-super-vl-120b-a12b',
    'stepfun-ai/step-5-preview',
    'qwen/qwen4-35b-a3b',
    'thinkingmachines/inkling-2-mini',
    'thinkingmachines/inkling-2-small',
    'nvidia/nemotron-3.5-bolt-e4b',
    'minimaxai/minimax-m3.1-flash',
    'z-ai/glm-5.3-flash',
    'nvidia/nemotron-3.5-lightning-30b-a3b',
    'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
  ],
  asked: 'qwen/qwen4-35b-a3b',
  prices: { 'moonshotai/kimi-k3.1-pro': { input: 0, output: 0, estimate: true } },
});
