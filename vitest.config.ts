import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['apps/*/test/**/*.test.ts', 'packages/*/test/**/*.test.ts', 'scripts/**/*.test.ts'],
    coverage: {
      include: ['apps/server/src/**/*.ts', 'packages/shared/src/**/*.ts'],
    },
  },
});
