import type { FastifyInstance } from 'fastify';
import { config, isAllowedCorsOrigin } from '@twiggy/config';
import { cancelOrderSchema, placeOrderSchema, previewOrderSchema } from '@twiggy/shared';
import {
  AppError,
  STREAM_TICKET_TTL_SECONDS,
  cancelOrder,
  events,
  extractBearerToken,
  getOrder,
  listOrders,
  placeOrder,
  previewOrder,
  signStreamTicket,
  trackOrder,
  verifyStreamTicket,
  verifyToken,
  type AuthUser,
  type OrderStatusEvent,
} from '@twiggy/core';
import { parseWith, qStr, requireAuth, userId, writeSse } from '../http';

export async function registerOrderRoutes(app: FastifyInstance): Promise<void> {
  /** Order preview — returns a single-use confirmation ID bound to user + cart + total + address. */
  app.post('/api/orders/preview', { preHandler: requireAuth }, async (request) => {
    const body = parseWith(previewOrderSchema, request.body ?? {});
    return previewOrder(userId(request), body);
  });

  /** Place an order — only works with a valid confirmation ID from preview. */
  app.post('/api/orders', { preHandler: requireAuth }, async (request, reply) => {
    const body = parseWith(placeOrderSchema, request.body);
    const result = await placeOrder(userId(request), body);
    return reply.code(201).send(result);
  });

  app.get('/api/orders', { preHandler: requireAuth }, async (request) => {
    const q = request.query as Record<string, unknown>;
    const filterRaw = qStr(q.filter) ?? qStr(q.status);
    const filter = filterRaw === 'active' || filterRaw === 'past' ? filterRaw : 'all';
    return listOrders(userId(request), filter);
  });

  /** Track the latest active order (or the latest order) — kept separate from /:id. */
  app.get('/api/orders/track', { preHandler: requireAuth }, async (request) => {
    const q = request.query as Record<string, unknown>;
    return trackOrder(userId(request), qStr(q.orderId) ?? qStr(q.orderNumber) ?? qStr(q.ref));
  });

  app.get<{ Params: { ref: string } }>('/api/orders/:ref/track', { preHandler: requireAuth }, async (request) => {
    return trackOrder(userId(request), request.params.ref);
  });

  app.get<{ Params: { ref: string } }>('/api/orders/:ref', { preHandler: requireAuth }, async (request) => {
    return { order: await getOrder(userId(request), request.params.ref) };
  });

  app.post<{ Params: { ref: string } }>('/api/orders/:ref/cancel', { preHandler: requireAuth }, async (request) => {
    const body = parseWith(cancelOrderSchema, request.body ?? {});
    return cancelOrder(userId(request), request.params.ref, body.reason);
  });

  /** Mint a short-lived ticket for the order SSE stream so the long-lived JWT never goes in a URL. */
  app.post<{ Params: { id: string } }>('/api/orders/:id/stream-ticket', { preHandler: requireAuth }, async (request) => {
    const authUser = request.user!;
    const order = await getOrder(authUser.id, request.params.id);
    const ticket = await signStreamTicket(authUser, order.id);
    return { ticket, orderId: order.id, expiresInSeconds: STREAM_TICKET_TTL_SECONDS };
  });

  /**
   * Live order status stream (SSE). EventSource cannot send Authorization headers, so it uses a
   * short-lived single-purpose ticket (`?ticket=` from POST /api/orders/:id/stream-ticket), bound
   * to this order and user. Accepts a Bearer header (curl/tests). `?token=` with the full JWT is
   * still accepted outside production only. Ownership is enforced per order in every path.
   */
  app.get<{ Params: { id: string } }>('/api/orders/:id/stream', async (request, reply) => {
    const q = request.query as Record<string, unknown>;
    const headerToken = extractBearerToken(request.headers.authorization);
    const ticket = qStr(q.ticket);
    const queryToken = qStr(q.token);
    let authUser: AuthUser;
    if (headerToken) {
      authUser = await verifyToken(headerToken);
    } else if (ticket) {
      authUser = await verifyStreamTicket(ticket, request.params.id);
    } else if (queryToken) {
      if (config.isProduction) {
        throw new AppError(
          'UNAUTHORIZED',
          'Long-lived tokens in stream URLs are disabled in production. Request a short-lived ticket from POST /api/orders/:id/stream-ticket and pass it as ?ticket=.',
          401,
        );
      }
      authUser = await verifyToken(queryToken);
    } else {
      throw new AppError('UNAUTHORIZED', 'Missing authentication token for stream.', 401);
    }

    const initial = await getOrder(authUser.id, request.params.id);

    reply.hijack();
    const raw = reply.raw;
    const origin = request.headers.origin;
    raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      ...(origin && isAllowedCorsOrigin(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {}),
    });
    writeSse(raw, 'status', { order: initial });

    const onStatus = (ev: OrderStatusEvent) => {
      if (ev.orderId !== initial.id) return;
      getOrder(authUser.id, initial.id)
        .then((view) => {
          if (raw.writableEnded) return;
          writeSse(raw, 'status', { order: view, event: ev });
          if (!view.isActive) {
            cleanup();
            raw.end();
          }
        })
        .catch(() => undefined);
    };

    const heartbeat = setInterval(() => {
      if (!raw.writableEnded) raw.write(': ping\n\n');
    }, 15_000);

    function cleanup() {
      clearInterval(heartbeat);
      events.off(`order.status:${initial.id}`, onStatus);
    }

    events.on(`order.status:${initial.id}`, onStatus);
    request.raw.on('close', cleanup);

    if (!initial.isActive) {
      cleanup();
      raw.end();
    }
    return reply;
  });
}
