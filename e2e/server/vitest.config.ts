import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { name: 'e2e-server', include: ['*.test.ts'], testTimeout: 200_000, hookTimeout: 60_000, maxWorkers: 3 },
});
