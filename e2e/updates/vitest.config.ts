import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'e2e-updates',
    include: ['*.test.ts'],
    globalSetup: ['./registry-setup.ts'],
    testTimeout: 240_000,
    hookTimeout: 120_000,
    maxWorkers: 3,
    reporters: ['verbose'],
  },
});
