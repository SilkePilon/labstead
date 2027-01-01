import type { Known } from '../offer.ts';

export default {
  at: '2027-01-01',
  models: {
    'deepseek-flash': { name: 'DeepSeek V4.1 Flash 1214', since: '2026-12-14', price: [0.3, 1.2, 0.006] },
    'deepseek-v4-flash': { name: 'DeepSeek V4 Flash', since: '2026-12-14', price: [0.3, 1.2, 0.006], old: true },
    'deepseek-v4-flash-vision-exp': {
      name: 'DeepSeek V4 Flash Vision Exp',
      since: '2026-12-14',
      price: [0.3, 1.2, 0.006],
      old: true,
    },
    'deepseek-v4-pro': { name: 'DeepSeek V4 Pro', since: '2026-08-13', price: [1.32, 3.96, 0.044] },
  },
  without: [],
} satisfies Known as Known;
