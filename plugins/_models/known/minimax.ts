import type { Known } from '../offer.ts';

export default {
  at: '2027-01-01',
  models: {
    'DeepSeek-Flash': { name: 'DeepSeek V4.1 Flash 1214', since: '2026-12-14', price: [0.15, 0.6, 0.003] },
    'MiniMax-M2': { name: 'MiniMax-M2', since: '2025-10-27', price: [0.3, 1.2], old: true },
    'MiniMax-M2.1': { name: 'MiniMax-M2.1', since: '2025-12-23', price: [0.3, 1.2, 0.03], old: true },
    'MiniMax-M2.5': { name: 'MiniMax-M2.5', since: '2026-02-12', price: [0.3, 1.2, 0.03], old: true },
    'MiniMax-M2.5-highspeed': {
      name: 'MiniMax-M2.5-highspeed',
      since: '2026-02-13',
      price: [0.6, 2.4, 0.03],
      old: true,
    },
    'MiniMax-M2.7': { name: 'MiniMax-M2.7', since: '2026-03-18', price: [0.3, 1.2, 0.06], old: true },
    'MiniMax-M2.7-highspeed': {
      name: 'MiniMax-M2.7-highspeed',
      since: '2026-03-18',
      price: [0.6, 2.4, 0.06],
      old: true,
    },
    'MiniMax-M3': { name: 'MiniMax-M3', since: '2026-06-01', price: [0.3, 1.2, 0.06] },
    'MiniMax-M3.1-Flash': { name: 'MiniMax-M3.1-Flash', since: '2026-10-19', price: [0.15, 0.6, 0.015] },
    'MiniMax-M4': { name: 'MiniMax-M4', since: '2026-12-03', price: [0.8, 3.1, 0.05] },
    'MiniMax-M4-Highspeed': { name: 'MiniMax-M4-Highspeed', since: '2026-12-14', price: [1.6, 6.2, 0.1] },
  },
  without: [],
} satisfies Known as Known;
