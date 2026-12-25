import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { cartAddSchema, cartUpdateSchema } from '@twiggy/shared';
import { addToCart, clearCart, getCart, removeCartItem, updateCartItem } from '@twiggy/core';
import { parseWith, requireAuth, userId } from '../http';

const cartAddBodySchema = cartAddSchema.extend({
  quantity: z.number().int().min(0).max(50).default(1),
  mode: z.enum(['add', 'set']).optional(),
  clearCart: z.boolean().optional(),
  budget: z.number().min(1).max(100000).optional(),
});

export async function registerCartRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/cart', { preHandler: requireAuth }, async (request) => {
    return getCart(userId(request));
  });

  app.post('/api/cart/items', { preHandler: requireAuth }, async (request, reply) => {
    const body = parseWith(cartAddBodySchema, request.body);
    const result = await addToCart(userId(request), body);
    return reply.code(200).send(result);
  });

  app.patch<{ Params: { dishId: string } }>('/api/cart/items/:dishId', { preHandler: requireAuth }, async (request) => {
    const body = parseWith(cartUpdateSchema, request.body);
    return updateCartItem(userId(request), request.params.dishId, body.quantity);
  });

  app.delete<{ Params: { dishId: string } }>('/api/cart/items/:dishId', { preHandler: requireAuth }, async (request) => {
    return removeCartItem(userId(request), request.params.dishId);
  });

  app.delete('/api/cart', { preHandler: requireAuth }, async (request) => {
    return clearCart(userId(request));
  });
}
