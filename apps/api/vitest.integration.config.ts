import { defineConfig } from 'vitest/config';
import { testDatabaseEnv } from './test/test-database.ts';

export default defineConfig({
  test: {
    include: ['test/**/*.integration.test.ts'],
    globalSetup: './test/global-setup.ts',
    env: testDatabaseEnv(),
  },
});
