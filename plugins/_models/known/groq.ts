import type { Known } from '../offer.ts';

export default {
  at: '2027-01-01',
  models: {
    'openai/gpt-oss-120b': { name: 'GPT OSS 120B', since: '2025-08-05', price: [0.33, 0.71, 0.17] },
    'openai/gpt-oss-20b': { name: 'GPT OSS 20B', since: '2025-08-05', price: [0.17, 0.36, 0.09] },
    'openai/gpt-oss-safeguard-20b': {
      name: 'Safety GPT OSS 20B',
      since: '2025-10-29',
      price: [0.17, 0.36, 0.09],
      early: true,
    },
    'qwen/qwen3.8-27b': { name: 'Qwen3.8 27B', since: '2026-08-14', price: [0.8, 4], early: true },
  },
  without: [
    'allam-2-7b',
    'canopylabs/orpheus-arabic-saudi',
    'canopylabs/orpheus-v1-english',
    'meta-llama/llama-prompt-guard-2-22m',
    'meta-llama/llama-prompt-guard-2-86m',
    'whisper-large-v3',
    'whisper-large-v3-turbo',
  ],
} satisfies Known as Known;
