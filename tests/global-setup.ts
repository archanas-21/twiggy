import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function run(label: string, args: string[], env: NodeJS.ProcessEnv): void {
  const res = spawnSync('npm', args, { cwd: root, env, shell: true, encoding: 'utf8' });
  if (res.status !== 0) {
    throw new Error(`${label} failed (exit ${res.status}):\n${res.stdout ?? ''}\n${res.stderr ?? ''}`);
  }
}

/**
 * Vitest global setup: reset the isolated test database (packages/database/prisma/test.db),
 * push the Prisma schema and seed the official dataset + admin account via the same scripts
 * used in development. The dev database (dev.db) is never touched.
 */
export default function setup(): void {
  const env = { ...process.env, DATABASE_URL: 'file:./test.db', NODE_ENV: 'test' };
  run('db reset', ['run', 'reset', '-w', '@twiggy/database'], env);
  run('seed', ['run', 'seed'], env);
}
