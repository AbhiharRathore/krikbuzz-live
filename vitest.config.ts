import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['apps/*/test/**/*.test.ts', 'packages/*/test/**/*.test.ts', 'scripts/**/*.test.ts'],
    testTimeout: 20_000, // some tests bowl a whole match, while the others keep Postgres busy
    coverage: {
      include: ['apps/server/src/**/*.ts', 'packages/shared/src/**/*.ts'],
    },
  },
});
