import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // The database tests boot an in-process Postgres (PGlite); give them room.
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
