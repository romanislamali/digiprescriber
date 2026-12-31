import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const databaseInternals = {
  group: [
    '**/generated/prisma/**',
    '!**/generated/prisma/enums.js',
    '**/prisma-clients.js',
    '**/audit-writer.js',
    '@prisma/*',
    'pg',
  ],
  message: 'Use what src/database exports; raw database clients are private to it.',
};
const identityDatabase = {
  group: ['**/identity-database.js'],
  message: 'Credentials and sessions are reachable only from src/authentication.',
};

export default defineConfig([
  globalIgnores(['**/dist', '**/coverage', 'apps/api/src/generated']),
  js.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      'no-console': 'error',
      // Nest modules are legitimately empty classes with a decorator.
      '@typescript-eslint/no-extraneous-class': 'off',
    },
  },
  {
    files: ['apps/api/**/*.ts', '*.js', 'scripts/*.js'],
    languageOptions: { globals: globals.node },
  },
  // Tenant isolation depends on every query going through the database module.
  {
    files: ['apps/api/src/**/*.ts'],
    ignores: ['apps/api/src/database/**', 'apps/api/src/authentication/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [databaseInternals, identityDatabase] }],
    },
  },
  {
    files: ['apps/api/src/authentication/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: [databaseInternals] }] },
  },
  {
    files: ['apps/api/src/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'MemberExpression[property.name=/^\\$(query|execute)RawUnsafe$/]',
          message: 'Unsafe raw SQL is banned. Use a tagged template with parameters.',
        },
      ],
    },
  },
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
    languageOptions: { globals: globals.browser },
  },
  prettier,
]);
