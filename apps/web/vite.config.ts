import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Read only the API port. Vite's own loadEnv would also apply NODE_ENV from this
// file, which puts React's development build into production bundles.
const envFile = resolve(import.meta.dirname, '../../.env');
const rootEnv = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};
const api = `http://127.0.0.1:${process.env.API_PORT ?? rootEnv.API_PORT ?? '4000'}`;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': api, '/health': api },
  },
  test: { environment: 'jsdom', include: ['src/**/*.test.{ts,tsx}'] },
});
