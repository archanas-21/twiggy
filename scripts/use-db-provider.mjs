#!/usr/bin/env node
// Switches the Prisma datasource provider between sqlite (local) and postgresql (production).
// Keeps a reference copy of the alternate schema next to schema.prisma.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const target = process.argv[2];
if (!['sqlite', 'postgresql'].includes(target)) {
  console.error('Usage: node scripts/use-db-provider.mjs <sqlite|postgresql>');
  process.exit(1);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prismaDir = path.join(root, 'packages/database/prisma');
const schemaPath = path.join(prismaDir, 'schema.prisma');
const current = readFileSync(schemaPath, 'utf8');
// Anchor to the start of a line so header comments mentioning a provider are never matched.
const providerRe = /^(\s*provider\s*=\s*")(sqlite|postgresql)(")/m;
const match = current.match(providerRe);
if (!match) {
  console.error('Could not find datasource provider in schema.prisma');
  process.exit(1);
}
const currentProvider = match[2];
const updated = current.replace(providerRe, `$1${target}$3`);

writeFileSync(schemaPath, updated);
// Keep the alternate reference schema in sync (generated from the same models).
const other = target === 'postgresql' ? 'sqlite' : 'postgresql';
const otherSchema = updated.replace(providerRe, `$1${other}$3`);
writeFileSync(path.join(prismaDir, `schema.${other}.prisma`), otherSchema);

if (currentProvider === target) {
  console.log(`schema.prisma already uses provider "${target}".`);
} else {
  console.log(`schema.prisma provider switched: ${currentProvider} -> ${target}`);
  console.log(`Reference copy written: packages/database/prisma/schema.${other}.prisma`);
}
if (target === 'postgresql') {
  console.log('');
  console.log('Next steps for PostgreSQL:');
  console.log('  1. Set DATABASE_URL="postgresql://USER:PASSWORD@HOST/DB?sslmode=require" in packages/database/.env (and root .env).');
  console.log('  2. npm run db:generate && npm run db:push && npm run seed');
  console.log('  3. Clear packages/database/prisma/dev.db if you no longer need the local SQLite file.');
} else {
  console.log('SQLite is active. DATABASE_URL should look like "file:./dev.db".');
}
