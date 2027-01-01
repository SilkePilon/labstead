import type { Known } from '../offer.ts';

export default {
  at: '2027-01-01',
  models: {
    'kimi-k3': { name: 'Kimi K3', since: '2026-07-16', price: [3, 15, 0.3] },
    'kimi-k3.1-pro': { name: 'Kimi K3.1 Pro', since: '2026-10-23', price: [2, 10, 0.2] },
    'kimi-k3.1-pro-highspeed': { name: 'Kimi K3.1 Pro Highspeed', since: '2026-10-23', price: [4, 20, 0.2] },
    'kimi-k3.2-flash': { name: 'Kimi K3.2 Flash', since: '2026-12-22', price: [0.3, 1.2, 0.006] },
  },
  without: [],
} satisfies Known as Known;
