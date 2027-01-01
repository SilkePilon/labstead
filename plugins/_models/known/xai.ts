import type { Known } from '../offer.ts';

export default {
  at: '2027-01-01',
  models: {
    'grok-4.20-0309-non-reasoning': { name: 'Grok 4.20 (Non-Reasoning)', since: '2026-03-09', price: [1.25, 2.5, 0.2] },
    'grok-4.20-0309-reasoning': { name: 'Grok 4.20 (Reasoning)', since: '2026-03-09', price: [1.25, 2.5, 0.2] },
    'grok-4.3': { name: 'Grok 4.3', since: '2026-04-17', price: [1.25, 2.5, 0.2] },
    'grok-4.5': { name: 'Grok 4.5', since: '2026-07-08', price: [2, 6, 0.3] },
    'grok-4.6': { name: 'Grok 4.6', since: '2026-08-12', price: [2, 6, 0.5] },
    'grok-4.7': { name: 'Grok 4.7', since: '2026-09-21', price: [2, 6, 0.5] },
  },
  without: [
    'grok-4.20-multi-agent-0309',
    'grok-imagine-image',
    'grok-imagine-video',
    'grok-imagine-video-1.5',
    'grok-imagine-video-1.5-lite',
  ],
} satisfies Known as Known;
