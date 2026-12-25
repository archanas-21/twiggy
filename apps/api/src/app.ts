import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import { config, isAllowedCorsOrigin } from '@twiggy/config';
import { prisma } from '@twiggy/database';
import { ALLERGENS, CITY_CENTERS, DIETS, ORDER_STATUSES, VEG_TYPES } from '@twiggy/shared';
import { getSimulatorStatus, isAppError } from '@twiggy/core';
import { registerAdminRoutes } from './routes/admin';
import { registerAuthRoutes } from './routes/auth';
import { registerCartRoutes } from './routes/cart';
import { registerOrderRoutes } from './routes/orders';
import { registerRestaurantRoutes } from './routes/restaurants';
import { registerUserRoutes } from './routes/users';

export interface BuildAppOptions {
  logger?: boolean;
}

export async function buildApp(opts: BuildAppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: opts.logger ?? false,
    bodyLimit: 1_048_576,
  });

  await app.register(cors, {
    origin: (origin, cb) => cb(null, isAllowedCorsOrigin(origin)),
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    exposedHeaders: ['Content-Type'],
    credentials: false,
    maxAge: 600,
  });

  // Structured JSON error envelope for every failure mode.
  app.setErrorHandler((err, request, reply) => {
    if (isAppError(err)) {
      return reply.code(err.statusCode).send({ error: err.toJSON() });
    }
    const anyErr = err as { statusCode?: number; code?: string; message?: string };
    const statusCode = typeof anyErr.statusCode === 'number' ? anyErr.statusCode : 500;
    if (statusCode >= 400 && statusCode < 500) {
      return reply.code(statusCode).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: anyErr.message || 'Bad request',
          allowed: false,
          details: { fastifyCode: anyErr.code },
        },
      });
    }
    console.error('[api] unhandled error:', err);
    return reply.code(500).send({
      error: { code: 'INTERNAL_ERROR', message: 'Something went wrong on our side. Please try again.', allowed: false },
    });
  });

  app.setNotFoundHandler((request, reply) => {
    reply.code(404).send({
      error: {
        code: 'NOT_FOUND',
        message: `Route ${request.method} ${request.url.split('?')[0]} was not found.`,
        allowed: false,
      },
    });
  });

  // ── Public endpoints ────────────────────────────────────────────────────
  app.get('/health', async () => {
    let db: 'up' | 'down' = 'up';
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch {
      db = 'down';
    }
    return {
      ok: db === 'up',
      service: 'twiggy-api',
      db,
      simulator: getSimulatorStatus(),
      time: new Date().toISOString(),
    };
  });

  app.get('/api/meta', async () => {
    const cuisineRows = await prisma.restaurant.findMany({ distinct: ['cuisine'], select: { cuisine: true }, orderBy: { cuisine: 'asc' } });
    return {
      name: 'TWIGGY — Powered by Genie AI',
      cities: Object.entries(CITY_CENTERS).map(([name, center]) => ({ name, ...center })),
      cuisines: cuisineRows.map((c) => c.cuisine),
      diets: DIETS,
      allergens: ALLERGENS,
      vegTypes: VEG_TYPES,
      orderStatuses: ORDER_STATUSES,
      pricing: {
        currency: 'INR',
        deliveryFee: Number(config.deliveryFee),
        packagingFee: Number(config.packagingFee),
        taxRate: Number(config.taxRate),
      },
      policies: {
        highValueThreshold: config.highValueThreshold,
        confirmationTtlSeconds: config.confirmationTtlSeconds,
        maxQtyPerItem: config.maxQtyPerItem,
        maxDeliveryRadiusKm: config.maxDeliveryRadiusKm,
        etaFormula: 'eta = prepMinutes + max(4, ceil(distanceKm / 20 km/h * 60)) + 3',
      },
      urls: {
        api: config.apiBaseUrl,
        mcp: config.mcpBaseUrl,
        genie: config.genieBaseUrl,
      },
    };
  });

  // ── Feature routes ──────────────────────────────────────────────────────
  await registerAuthRoutes(app);
  await registerUserRoutes(app);
  await registerRestaurantRoutes(app);
  await registerCartRoutes(app);
  await registerOrderRoutes(app);
  await registerAdminRoutes(app);

  return app;
}
