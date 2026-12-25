import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '@twiggy/database';
import { AppError, getSimulatorStatus } from '@twiggy/core';
import { ORDER_STATUSES, ORDER_STATUS_LABELS, formatINR } from '@twiggy/shared';
import { parseWith, qNum, qStr, requireAdmin } from '../http';

const restaurantPatchSchema = z.object({ isOpen: z.boolean() });

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function registerAdminRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/admin/stats', { preHandler: requireAdmin }, async () => {
    const [
      totalUsers,
      evalUsers,
      totalRestaurants,
      openRestaurants,
      totalDishes,
      totalOrders,
      totalConversations,
      ordersByStatusRows,
      revenueAgg,
      latestRun,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { isEval: true } }),
      prisma.restaurant.count(),
      prisma.restaurant.count({ where: { isOpen: true } }),
      prisma.dish.count(),
      prisma.order.count(),
      prisma.conversation.count(),
      prisma.order.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.order.aggregate({ where: { status: { not: 'CANCELLED' } }, _sum: { total: true }, _avg: { total: true } }),
      prisma.evaluationRun.findFirst({ orderBy: { startedAt: 'desc' } }),
    ]);

    const ordersByStatus: Record<string, number> = {};
    for (const s of ORDER_STATUSES) ordersByStatus[s] = 0;
    for (const row of ordersByStatusRows) ordersByStatus[row.status] = row._count._all;

    const activeOrders =
      ordersByStatus.PLACED + ordersByStatus.ACCEPTED + ordersByStatus.PREPARING + ordersByStatus.OUT_FOR_DELIVERY;

    return {
      users: { total: totalUsers, eval: evalUsers, regular: totalUsers - evalUsers },
      restaurants: { total: totalRestaurants, open: openRestaurants, closed: totalRestaurants - openRestaurants },
      dishes: { total: totalDishes },
      orders: {
        total: totalOrders,
        active: activeOrders,
        byStatus: ordersByStatus,
        labels: ORDER_STATUS_LABELS,
        revenue: Number(revenueAgg._sum.total ?? 0),
        revenueFormatted: formatINR(Number(revenueAgg._sum.total ?? 0)),
        avgOrderValue: Number(revenueAgg._avg.total ?? 0),
      },
      conversations: { total: totalConversations },
      evaluation: latestRun
        ? {
            runId: latestRun.id,
            provider: latestRun.provider,
            model: latestRun.model,
            startedAt: latestRun.startedAt.toISOString(),
            scenarioCount: latestRun.scenarioCount,
            successCount: latestRun.successCount,
            metrics: parseJson<Record<string, unknown>>(latestRun.metrics, {}),
          }
        : null,
      simulator: getSimulatorStatus(),
      generatedAt: new Date().toISOString(),
    };
  });

  app.get('/api/admin/orders', { preHandler: requireAdmin }, async (request) => {
    const q = request.query as Record<string, unknown>;
    const status = qStr(q.status);
    const limit = Math.min(Math.max(qNum(q.limit) ?? 50, 1), 200);
    const orders = await prisma.order.findMany({
      where: status ? { status: status.toUpperCase() } : undefined,
      orderBy: { placedAt: 'desc' },
      take: limit,
      include: {
        items: { select: { name: true, quantity: true } },
        user: { select: { id: true, email: true, name: true, isEval: true } },
      },
    });
    return {
      orders: orders.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        status: o.status,
        statusLabel: ORDER_STATUS_LABELS[o.status as keyof typeof ORDER_STATUS_LABELS] ?? o.status,
        userId: o.userId,
        user: o.user,
        restaurantId: o.restaurantId,
        restaurantName: o.restaurantName,
        restaurantCity: o.restaurantCity,
        itemCount: o.items.reduce((s, i) => s + i.quantity, 0),
        itemsPreview: o.items.slice(0, 4).map((i) => `${i.quantity}× ${i.name}`),
        total: Number(o.total),
        etaMinutes: o.etaMinutes,
        placedAt: o.placedAt.toISOString(),
        estimatedDeliveryAt: o.estimatedDeliveryAt.toISOString(),
        cancelledAt: o.cancelledAt ? o.cancelledAt.toISOString() : null,
        cancelReason: o.cancelReason,
      })),
    };
  });

  app.get('/api/admin/users', { preHandler: requireAdmin }, async (request) => {
    const q = request.query as Record<string, unknown>;
    const limit = Math.min(Math.max(qNum(q.limit) ?? 50, 1), 200);
    const users = await prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        isEval: true,
        createdAt: true,
        profile: true,
        _count: { select: { orders: true, conversations: true } },
      },
    });
    return {
      users: users.map((u) => ({
        id: u.id,
        email: u.email,
        name: u.name,
        role: u.role,
        isEval: u.isEval,
        createdAt: u.createdAt.toISOString(),
        diet: u.profile?.diet ?? null,
        allergens: parseJson<string[]>(u.profile?.allergens, []),
        city: u.profile?.city ?? null,
        budget: u.profile?.budget !== null && u.profile?.budget !== undefined ? Number(u.profile.budget) : null,
        orderCount: u._count.orders,
        conversationCount: u._count.conversations,
      })),
    };
  });

  app.get('/api/admin/restaurants', { preHandler: requireAdmin }, async (request) => {
    const q = request.query as Record<string, unknown>;
    const city = qStr(q.city);
    const query = qStr(q.query)?.toLowerCase();
    const restaurants = await prisma.restaurant.findMany({
      where: city ? { city } : undefined,
      orderBy: { id: 'asc' },
      include: {
        _count: { select: { dishes: true, orders: true } },
        dishes: { select: { vegType: true, jainFriendly: true, available: true, price: true } },
      },
    });
    const items = restaurants
      .filter((r) => !query || r.name.toLowerCase().includes(query) || r.id.toLowerCase().includes(query) || r.cuisine.toLowerCase().includes(query))
      .map((r) => ({
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: r.description,
        rating: r.rating,
        openHours: r.openHours,
        isOpen: r.isOpen,
        priceBand: r.priceBand,
        dishCount: r._count.dishes,
        orderCount: r._count.orders,
        vegDishCount: r.dishes.filter((d) => d.vegType === 'veg').length,
        jainDishCount: r.dishes.filter((d) => d.jainFriendly).length,
      }));
    return { total: items.length, items };
  });

  app.patch<{ Params: { id: string } }>('/api/admin/restaurants/:id', { preHandler: requireAdmin }, async (request) => {
    const body = parseWith(restaurantPatchSchema, request.body);
    const existing = await prisma.restaurant.findUnique({ where: { id: request.params.id }, select: { id: true } });
    if (!existing) throw new AppError('NOT_FOUND', `Restaurant "${request.params.id}" was not found.`, 404);
    const updated = await prisma.restaurant.update({
      where: { id: request.params.id },
      data: { isOpen: body.isOpen },
      select: { id: true, name: true, isOpen: true },
    });
    return { restaurant: updated };
  });

  app.get('/api/admin/evaluation', { preHandler: requireAdmin }, async (request) => {
    const q = request.query as Record<string, unknown>;
    const runId = qStr(q.runId);
    const runs = await prisma.evaluationRun.findMany({ orderBy: { startedAt: 'desc' }, take: 10 });
    const target = runId ? await prisma.evaluationRun.findUnique({ where: { id: runId } }) : runs[0] ?? null;
    const results = target
      ? await prisma.evaluationResult.findMany({ where: { runId: target.id }, orderBy: { createdAt: 'asc' } })
      : [];
    return {
      runs: runs.map((r) => ({
        id: r.id,
        provider: r.provider,
        model: r.model,
        startedAt: r.startedAt.toISOString(),
        finishedAt: r.finishedAt ? r.finishedAt.toISOString() : null,
        scenarioCount: r.scenarioCount,
        officialCount: r.officialCount,
        syntheticCount: r.syntheticCount,
        successCount: r.successCount,
        metrics: parseJson<Record<string, unknown>>(r.metrics, {}),
        reportPath: r.reportPath,
      })),
      selected: target
        ? {
            id: target.id,
            provider: target.provider,
            model: target.model,
            startedAt: target.startedAt.toISOString(),
            metrics: parseJson<Record<string, unknown>>(target.metrics, {}),
            results: results.map((r) => ({
              id: r.id,
              scenarioId: r.scenarioId,
              source: r.source,
              text: r.text,
              expected: parseJson<Record<string, unknown>>(r.expected, {}),
              actual: parseJson<Record<string, unknown>>(r.actual, {}),
              success: r.success,
              violations: parseJson<string[]>(r.violations, []),
              toolCalls: r.toolCalls,
              latencyMs: r.latencyMs,
              failureReason: r.failureReason,
            })),
          }
        : null,
    };
  });

  app.get('/api/admin/simulator', { preHandler: requireAdmin }, async () => {
    return getSimulatorStatus();
  });
}
