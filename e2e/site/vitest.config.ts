import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { name: 'e2e-site', include: ['*.test.ts'], testTimeout: 180_000, hookTimeout: 60_000, maxWorkers: 1 },
});
