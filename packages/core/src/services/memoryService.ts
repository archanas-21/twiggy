import { prisma, type PrismaClient } from '@twiggy/database';

export interface MemoryData {
  orderCount: number;
  lastOrderAt: string | null;
  lastOrderId: string | null;
  lastOrderNumber: string | null;
  lastRestaurantId: string | null;
  lastRestaurantName: string | null;
  lastOrderItems: { name: string; quantity: number }[];
  favoriteRestaurants: { restaurantId: string; name: string; cuisine: string; count: number }[];
  favoriteCuisines: { cuisine: string; count: number }[];
  favoriteDishes: { name: string; count: number; restaurantName: string }[];
  avgOrderTotal: number;
  lastOrderTotal: number | null;
  updatedAt: string;
}

type Db = PrismaClient | Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

/**
 * Preference memory derived ONLY from the user's previous orders (restaurant/cuisine/dish affinity
 * and spend). It never stores or infers allergies or dietary permissions.
 */
export async function computeMemoryData(userId: string, db: Db = prisma): Promise<MemoryData> {
  const orders = await db.order.findMany({
    where: { userId, status: { not: 'CANCELLED' } },
    orderBy: { placedAt: 'desc' },
    take: 50,
    include: { items: true, restaurant: { select: { cuisine: true } } },
  });

  const restaurantCounts = new Map<string, { restaurantId: string; name: string; cuisine: string; count: number }>();
  const cuisineCounts = new Map<string, number>();
  const dishCounts = new Map<string, { name: string; count: number; restaurantName: string }>();
  let totalSpend = 0;

  for (const order of orders) {
    totalSpend += Number(order.total);
    const r = restaurantCounts.get(order.restaurantId) ?? {
      restaurantId: order.restaurantId,
      name: order.restaurantName,
      cuisine: order.restaurant?.cuisine ?? 'Multi-cuisine',
      count: 0,
    };
    r.count += 1;
    restaurantCounts.set(order.restaurantId, r);
    cuisineCounts.set(r.cuisine, (cuisineCounts.get(r.cuisine) ?? 0) + 1);
    for (const item of order.items) {
      const baseName = item.name.replace(/\s*\((Regular|Large|Special|Combo|Family)\)\s*$/i, '');
      const d = dishCounts.get(baseName) ?? { name: baseName, count: 0, restaurantName: order.restaurantName };
      d.count += item.quantity;
      dishCounts.set(baseName, d);
    }
  }

  const last = orders[0] ?? null;
  return {
    orderCount: orders.length,
    lastOrderAt: last ? last.placedAt.toISOString() : null,
    lastOrderId: last?.id ?? null,
    lastOrderNumber: last?.orderNumber ?? null,
    lastRestaurantId: last?.restaurantId ?? null,
    lastRestaurantName: last?.restaurantName ?? null,
    lastOrderItems: last ? last.items.map((i) => ({ name: i.name, quantity: i.quantity })) : [],
    favoriteRestaurants: [...restaurantCounts.values()].sort((a, b) => b.count - a.count).slice(0, 5),
    favoriteCuisines: [...cuisineCounts.entries()]
      .map(([cuisine, count]) => ({ cuisine, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5),
    favoriteDishes: [...dishCounts.values()].sort((a, b) => b.count - a.count).slice(0, 8),
    avgOrderTotal: orders.length > 0 ? Math.round((totalSpend / orders.length) * 100) / 100 : 0,
    lastOrderTotal: last ? Number(last.total) : null,
    updatedAt: new Date().toISOString(),
  };
}

/** Recompute and persist preference memory for a user. */
export async function refreshMemory(userId: string, db: Db = prisma): Promise<MemoryData | null> {
  const data = await computeMemoryData(userId, db);
  if (data.orderCount === 0) return null;
  await db.userPreference.upsert({
    where: { userId },
    update: { data: JSON.stringify(data) },
    create: { userId, data: JSON.stringify(data) },
  });
  return data;
}
