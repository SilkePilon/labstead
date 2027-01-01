import type { Known } from '../offer.ts';

export default {
  at: '2027-01-01',
  models: {
    'minimaxai/minimax-m3.1-flash': { name: 'MiniMax-M3.1-Flash', since: '2026-10-19', price: [0, 0] },
    'moonshotai/kimi-k3.1-pro': { name: 'Kimi K3.1 Pro', since: '2026-10-23', price: [0, 0] },
    'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning': {
      name: 'Nemotron 3 Nano Omni',
      since: '2026-04-28',
      price: [0, 0],
    },
    'nvidia/nemotron-3-ultra-550b-a55b': { name: 'Nemotron 3 Ultra 550B A55B', since: '2026-06-04', price: [0, 0] },
    'nvidia/nemotron-3.5-bolt-e4b': { name: 'Nemotron 3.5 Bolt E4B', since: '2026-10-23', price: [0, 0] },
    'nvidia/nemotron-3.5-lightning-30b-a3b': {
      name: 'Nemotron 3.5 Lightning 30B A3B',
      since: '2026-08-11',
      price: [0, 0],
    },
    'nvidia/nemotron-3.5-super-vl-120b-a12b': {
      name: 'Nemotron 3.5 Super VL 120B A12B',
      since: '2026-10-15',
      price: [0, 0],
      early: true,
    },
    'poolside/laguna-xs-2.1': { name: 'Laguna XS 2.1', since: '2026-07-02', price: [0, 0] },
    'qwen/qwen4-35b-a3b': { name: 'Qwen4 35B-A3B', since: '2026-12-04', price: [0, 0] },
    'stepfun-ai/step-5-preview': { name: 'Step 5 Preview', since: '2026-09-16', price: [0, 0], early: true },
    'thinkingmachines/inkling-2-mini': { name: 'Inkling 2 Mini', since: '2026-11-20', price: [0, 0] },
    'thinkingmachines/inkling-2-small': { name: 'Inkling 2 Small', since: '2026-11-05', price: [0, 0] },
    'z-ai/glm-5.3-flash': { name: 'GLM-5.3-Flash', since: '2026-08-26', price: [0, 0] },
  },
  without: [
    'black-forest-labs/flux_2-klein-4b',
    'nvidia/active-speaker-detection',
    'nvidia/ising-calibration-1.5-31b',
    'nvidia/llama-3.1-nemotron-safety-guard-8b-v3',
    'nvidia/magpie-tts-zeroshot',
    'nvidia/riva-translate-4b-instruct-v2',
    'nvidia/studiovoice',
    'nvidia/synthetic-video-detector',
    'qwen/qwen-image',
    'qwen/qwen-image-edit',
  ],
} satisfies Known as Known;
