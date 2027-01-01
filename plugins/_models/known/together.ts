import type { Known } from '../offer.ts';

export default {
  at: '2027-01-01',
  models: {
    'deepseek-ai/DeepSeek-V4.1-Flash': { name: 'DeepSeek V4.1 Flash', since: '2026-09-10', price: [0.3, 1.2, 0.006] },
    'deepseek-ai/DeepSeek-V4.1-Flash-1017': {
      name: 'DeepSeek V4.1 Flash 1017',
      since: '2026-10-17',
      price: [0.3, 1.2, 0.006],
    },
    'deepseek-ai/DeepSeek-V4.1-Flash-1017-fast': {
      name: 'DeepSeek V4.1 Flash 1017 Fast',
      since: '2026-10-17',
      price: [0.6, 2.4, 0.012],
    },
    'deepseek-ai/DeepSeek-V4.1-Flash-1017-spot': {
      name: 'DeepSeek V4.1 Flash 1017 Spot',
      since: '2026-10-17',
      price: [0.2, 0.8, 0.004],
    },
    'deepseek-ai/DeepSeek-V4.1-Flash-1214': {
      name: 'DeepSeek V4.1 Flash 1214',
      since: '2026-12-14',
      price: [0.24, 0.96, 0.0048],
    },
    'deepseek-ai/DeepSeek-V4.1-Flash-1214-fast': {
      name: 'DeepSeek V4.1 Flash 1214 Fast',
      since: '2026-12-14',
      price: [0.48, 1.92, 0.0096],
    },
    'deepseek-ai/DeepSeek-V4.1-Flash-1214-spot': {
      name: 'DeepSeek V4.1 Flash 1214 Spot',
      since: '2026-12-14',
      price: [0.09, 0.36, 0.0015],
    },
    'elorian-labs/glimpse-1.0': { name: 'Glimpse 1.0', since: '2026-10-16', price: [0.6, 3, 0.06] },
    'meta-models/Muse-Glimmer-30B': { name: 'Muse Glimmer 30B', since: '2026-08-10', price: [0.35, 1.5, 0.04] },
    'meta-models/Muse-Spark-Open-816B-A42B': {
      name: 'Muse Spark Open',
      since: '2026-10-15',
      price: [1.25, 4.25, 0.15],
    },
    'MiniMaxAI/MiniMax-M3.1-Flash': { name: 'MiniMax-M3.1-Flash', since: '2026-10-19', price: [0.15, 0.6, 0.015] },
    'moonshotai/Kimi-K3': { name: 'Kimi K3', since: '2026-07-16', price: [3, 15, 0.3] },
    'moonshotai/Kimi-K3.1-Pro': { name: 'Kimi K3.1 Pro', since: '2026-10-23', price: [2, 10, 0.2] },
    'nvidia/NVIDIA-Nemotron-3.5-Super-VL': {
      name: 'Nemotron 3.5 Super VL 120B A12B',
      since: '2026-10-15',
      price: [0.15, 0.5, 0.02],
    },
    'Qwen/Qwen3.5-9B': { name: 'Qwen3.5 9B', since: '2026-02-23', price: [0.17, 0.25] },
    'ricursive-ai/Ripple-65B-Preview': { name: 'Ripple 65B Preview', since: '2026-11-04', price: [0.2, 0.6, 0.02] },
    'stepfun-ai/Step-5': { name: 'Step 5', since: '2026-12-01', price: [1, 2.7, 0.1] },
    'tencent/Hy4': { name: 'Hy4', since: '2026-11-04', price: [0.834, 2.501, 0.042] },
    'thinkingmachines/Inkling-2-Small': { name: 'Inkling 2 Small', since: '2026-11-05', price: [0.3, 1, 0.03] },
    'zai-org/GLM-5.2': { name: 'GLM-5.2', since: '2026-06-16', price: [1.4, 4.4, 0.26] },
    'zai-org/GLM-5.3': { name: 'GLM-5.3', since: '2026-08-14', price: [1.26, 3.96, 0.234] },
    'zai-org/GLM-5.3-Flash': { name: 'GLM-5.3-Flash', since: '2026-08-26', price: [0.15, 0.5, 0.03] },
  },
  without: [],
} satisfies Known as Known;
