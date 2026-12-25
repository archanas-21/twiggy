import { afterAll } from 'vitest';
import { disconnectPrisma } from '@twiggy/database';

// Belt-and-braces: the worker may be reused across test files that each build Fastify apps.
afterAll(async () => {
  await disconnectPrisma().catch(() => undefined);
});
