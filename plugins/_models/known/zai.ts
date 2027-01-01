import type { Known } from '../offer.ts';

export default {
  at: '2027-01-01',
  models: {
    'glm-4-32b-0414-128k': { name: 'GLM-4-32B-0414-128K', since: '2025-04-14', price: [0.1, 0.1] },
    'glm-4.5': { name: 'GLM-4.5', since: '2025-07-28', price: [0.6, 2.2, 0.11] },
    'glm-4.5-air': { name: 'GLM-4.5-Air', since: '2025-07-28', price: [0.2, 1.1, 0.03] },
    'glm-4.5-flash': { name: 'GLM-4.5-Flash', since: '2025-07-28', price: [0, 0, 0] },
    'glm-4.5v': { name: 'GLM-4.5V', since: '2025-08-11', price: [0.6, 1.8, 0.11] },
    'glm-4.6': { name: 'GLM-4.6', since: '2025-09-30', price: [0.6, 2.2, 0.11] },
    'glm-4.6v': { name: 'GLM-4.6V', since: '2025-12-08', price: [0.3, 0.9, 0.05] },
    'glm-4.6v-flash': { name: 'GLM-4.6V-Flash', since: '2025-12-08', price: [0, 0, 0] },
    'glm-4.7': { name: 'GLM-4.7', since: '2025-12-22', price: [0.6, 2.2, 0.11] },
    'glm-4.7-flash': { name: 'GLM-4.7-Flash', since: '2026-01-19', price: [0, 0, 0] },
    'glm-4.7-flashx': { name: 'GLM-4.7-FlashX', since: '2026-01-19', price: [0.07, 0.4, 0.01] },
    'glm-5': { name: 'GLM-5', since: '2026-02-12', price: [1, 3.2, 0.2] },
    'glm-5-turbo': { name: 'GLM-5-Turbo', since: '2026-03-15', price: [1.2, 4, 0.24] },
    'glm-5.1': { name: 'GLM-5.1', since: '2026-04-07', price: [1.4, 4.4, 0.26] },
    'glm-5.2': { name: 'GLM-5.2', since: '2026-06-16', price: [1.4, 4.4, 0.26] },
    'glm-5.3': { name: 'GLM-5.3', since: '2026-08-14', price: [1.4, 4.4, 0.26] },
    'glm-5.3-flash': { name: 'GLM-5.3-Flash', since: '2026-08-26', price: [0.15, 0.5, 0.03] },
    'glm-5.3-flashx': { name: 'GLM-5.3-FlashX', since: '2026-09-18', price: [0.37, 1.25, 0.075] },
    'glm-5.3-flashx-legal': { name: 'GLM-5.3-FlashX-Legal', since: '2026-11-02', price: [0.37, 1.25, 0.075] },
    'glm-5.4': { name: 'GLM-5.4', since: '2026-11-23', price: [1.4, 4.4, 0.26] },
    'glm-5v-turbo': { name: 'GLM-5V-Turbo', since: '2026-04-02', price: [1.2, 4, 0.24] },
  },
  without: [],
} satisfies Known as Known;
