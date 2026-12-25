import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const root = path.dirname(fileURLToPath(import.meta.url));

// Deterministic test environment. Set BEFORE any workspace module loads @twiggy/config, whose
// dotenv loader never overrides variables that are already present. Tests run against an
// isolated SQLite database (packages/database/prisma/test.db), never the dev database.
Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: 'file:./test.db',
  JWT_SECRET: 'twiggy-test-only-jwt-secret-not-for-production',
  GENIE_PROVIDER: 'local',
  AI_API_KEY: '',
  SIM_ENABLED: 'false',
  PORT: '4100',
  MCP_PORT: '4101',
  GENIE_PORT: '4102',
  API_BASE_URL: 'http://localhost:4100',
  MCP_BASE_URL: 'http://localhost:4101',
  GENIE_BASE_URL: 'http://localhost:4102',
  HIGH_VALUE_THRESHOLD: '2000',
  CONFIRMATION_TTL_SECONDS: '300',
  ADMIN_EMAIL: 'admin@twiggy.test',
  ADMIN_PASSWORD: 'admin-test-password',
});

const src = (pkg: string) => path.join(root, 'packages', pkg, 'src', 'index.ts');

export default defineConfig({
  resolve: {
    alias: {
      '@twiggy/shared': src('shared'),
      '@twiggy/core': src('core'),
      '@twiggy/database': src('database'),
      '@twiggy/config': src('config'),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    globalSetup: ['tests/global-setup.ts'],
    setupFiles: ['tests/setup.ts'],
    // The suites share one SQLite test database, so files run sequentially.
    fileParallelism: false,
    pool: 'forks',
    testTimeout: 30_000,
    hookTimeout: 90_000,
  },
});
