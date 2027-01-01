import type { Known } from '../offer.ts';

export default {
  at: '2027-01-01',
  models: {
    'gpt-oss-120b': { name: 'GPT OSS 120B', since: '2025-08-05', price: [0.35, 0.75, 0.35] },
    'inkling-2-small': { name: 'Inkling 2 Small', since: '2026-11-05', price: [0.19, 1.5, 0.19], early: true },
    'qwen-3.8-27b': { name: 'Qwen3.8 27B', since: '2026-08-14', price: [0.99, 1.49, 0.99] },
  },
  without: [],
} satisfies Known as Known;
