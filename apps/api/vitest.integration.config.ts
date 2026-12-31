import { defineConfig } from 'vitest/config';
import { testDatabaseEnv } from './test/test-database.ts';

export default defineConfig({
  test: {
    include: ['test/**/*.integration.test.ts'],
    globalSetup: './test/global-setup.ts',
    env: {
      ...testDatabaseEnv(),
      WEB_ORIGIN: 'http://127.0.0.1:5173',
      IDENTIFIER_HASH_KEY: 'synthetic-key-for-tests-only-0123456789',
      SMTP_URL: 'smtp://127.0.0.1:1', // nothing listens: tests replace the sender
      EMAIL_FROM: 'DigiPrescriber <no-reply@example.test>',
      // Lets each test act as a different client address through X-Forwarded-For.
      TRUST_PROXY: 'loopback',
    },
  },
});
