import { describe, expect, it } from 'vitest';
import { validateEnv } from './env.js';

const valid = {
  NODE_ENV: 'test',
  WEB_ORIGIN: 'http://127.0.0.1:5173',
  IDENTIFIER_HASH_KEY: 'k'.repeat(48),
  SMTP_URL: 'smtp://127.0.0.1:1025',
  EMAIL_FROM: 'DigiPrescriber <no-reply@example.test>',
  DATABASE_APP_URL: 'postgresql://app:pass@127.0.0.1:5442/db',
  DATABASE_AUTH_URL: 'postgresql://auth:pass@127.0.0.1:5442/db',
};

describe('validateEnv', () => {
  it('applies defaults and binds to loopback unless told otherwise', () => {
    expect(validateEnv(valid)).toMatchObject({ API_HOST: '127.0.0.1', API_PORT: 4000 });
  });

  it('coerces the port to a number', () => {
    expect(validateEnv({ ...valid, API_PORT: '4100' }).API_PORT).toBe(4100);
  });

  it.each([
    ['NODE_ENV', { NODE_ENV: undefined }],
    ['API_PORT', { API_PORT: '70000' }],
    ['WEB_ORIGIN', { WEB_ORIGIN: undefined }],
    ['WEB_ORIGIN', { WEB_ORIGIN: 'http://app.example.test' }],
    ['WEB_ORIGIN', { WEB_ORIGIN: 'https://app.example.test/' }],
    ['IDENTIFIER_HASH_KEY', { IDENTIFIER_HASH_KEY: 'change-me-identifiers' }],
    ['SMTP_URL', { SMTP_URL: 'smtp://mail.example.test:25' }],
    ['DATABASE_APP_URL', { DATABASE_APP_URL: undefined }],
    ['DATABASE_AUTH_URL', { DATABASE_AUTH_URL: undefined }],
    ['DATABASE_APP_URL', { DATABASE_APP_URL: 'mysql://user:pass@localhost/db' }],
  ])('rejects an invalid %s', (name, override) => {
    expect(() => validateEnv({ ...valid, ...override })).toThrow(name);
  });

  it('does not reveal secret values in the error', () => {
    const attempt = () =>
      validateEnv({ ...valid, DATABASE_APP_URL: 'mysql://user:s3cret@localhost/db' });
    expect(attempt).toThrow(/^Invalid or missing environment variables: DATABASE_APP_URL$/);
  });
});
