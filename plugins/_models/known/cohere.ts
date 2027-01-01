import type { Known } from '../offer.ts';

export default {
  at: '2027-01-01',
  models: {
    'command-a-03-2025': { name: 'Command A', since: '2025-03-13', price: [2.5, 10] },
    'command-a-plus-05-2026': { name: 'Command A Plus', since: '2026-05-20' },
    'command-a-reasoning-08-2025': { name: 'Command A Reasoning', since: '2025-08-21', price: [2.5, 10] },
    'command-a-translate-08-2025': { name: 'Command A Translate', since: '2025-08-28', price: [2.5, 10] },
    'command-r-08-2024': { name: 'Command R', since: '2024-08-30', price: [0.15, 0.6] },
    'command-r-plus-08-2024': { name: 'Command R+', since: '2024-08-30', price: [2.5, 10] },
    'command-r7b-12-2024': { name: 'Command R7B', since: '2024-12-13', price: [0.0375, 0.15] },
    'command-r7b-arabic-02-2025': { name: 'Command R7B Arabic', since: '2025-02-27', price: [0.0375, 0.15] },
    'north-mini-code-1-0': { name: 'North Mini Code', since: '2026-06-09' },
    'north-mini-code-1.0': { name: 'North Mini Code', since: '2026-06-09' },
    'tiny-aya-earth': { name: 'Tiny Aya Earth', since: '2026-02-17' },
    'tiny-aya-fire': { name: 'Tiny Aya Fire', since: '2026-02-17' },
    'tiny-aya-global': { name: 'Tiny Aya Global', since: '2026-02-17' },
    'tiny-aya-water': { name: 'Tiny Aya Water', since: '2026-02-17' },
  },
  without: [
    'c4ai-aya-expanse-32b',
    'c4ai-aya-vision-32b',
    'command-a-vision-07-2025',
    'north-small-translate-09-2026',
    'north-small-translate-1.0',
  ],
} satisfies Known as Known;
