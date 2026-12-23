import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['apps/*/test/**/*.test.ts', 'packages/*/test/**/*.test.ts', 'scripts/**/*.test.ts'],
    testTimeout: 20_000, // some tests bowl a whole match, while the others keep Postgres busy
    hookTimeout: 30_000, // the first DROP DATABASE waits until all files' databases are on disk
    coverage: {
      include: ['apps/server/src/**/*.ts', 'packages/shared/src/**/*.ts'],
    },
  },
});
