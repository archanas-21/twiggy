/**
 * Seeds the database: validates + imports the dataset (restaurants, dishes) and upserts the
 * admin account. Idempotent — safe to run repeatedly. Does not delete orders or users.
 *
 * Usage: npm run seed [-- <dataDir>]
 */
import path from 'node:path';
import { prisma, disconnectPrisma } from '@twiggy/database';
import { config, REPO_ROOT } from '@twiggy/config';
import { defaultDataDir, hashPassword, importDataset } from '@twiggy/core';

async function main() {
  const dataDir = process.argv[2] ? path.resolve(process.argv[2]) : defaultDataDir();
  console.log(`\nTWIGGY seed — data dir: ${dataDir}`);
  console.log(`Database URL: ${config.databaseUrl}`);

  const report = await importDataset(dataDir, { db: prisma });
  console.log(`Imported official dataset: ${report.restaurants} restaurants, ${report.dishes} dishes in ${report.durationMs} ms`);
  console.log(`  closed restaurants: ${report.closedRestaurants}, injection-flagged descriptions: ${report.injectionFlaggedRestaurants}`);
  console.log(
    `Extended catalog: ${report.extendedCities} more cities → ${report.extendedRestaurants} restaurants, ${report.extendedDishes} dishes (+${report.addedRestaurants} restaurants, +${report.addedDishes} dishes this run)`,
  );

  const adminEmail = config.adminEmail.trim().toLowerCase();
  const existingAdmin = await prisma.user.findUnique({ where: { email: adminEmail } });
  const passwordHash = await hashPassword(config.adminPassword);
  if (existingAdmin) {
    await prisma.user.update({
      where: { id: existingAdmin.id },
      data: { role: 'ADMIN', passwordHash, name: existingAdmin.name || 'Twiggy Admin' },
    });
    console.log(`Admin account refreshed: ${adminEmail}`);
  } else {
    const admin = await prisma.user.create({
      data: {
        email: adminEmail,
        passwordHash,
        name: 'Twiggy Admin',
        role: 'ADMIN',
        profile: { create: { diet: 'nonveg', allergens: '[]', city: 'Bengaluru' } },
      },
    });
    console.log(`Admin account created: ${adminEmail} (id ${admin.id})`);
  }

  const [restaurantCount, dishCount, userCount] = await Promise.all([
    prisma.restaurant.count(),
    prisma.dish.count(),
    prisma.user.count(),
  ]);
  console.log(`Database now has ${restaurantCount} restaurants, ${dishCount} dishes, ${userCount} users.`);
  console.log('Seed complete.');
}

main()
  .catch((err) => {
    console.error('\nSeed failed:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });
