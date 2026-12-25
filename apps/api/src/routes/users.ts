import type { FastifyInstance } from 'fastify';
import { addressInputSchema, profileUpdateSchema } from '@twiggy/shared';
import {
  createAddress,
  deleteAddress,
  deleteMemory,
  getMe,
  getMemory,
  listAddresses,
  setDefaultAddress,
  updateAddress,
  updateProfile,
} from '@twiggy/core';
import { parseWith, requireAuth, userId } from '../http';

export async function registerUserRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/me', { preHandler: requireAuth }, async (request) => {
    return getMe(userId(request));
  });

  app.patch('/api/me', { preHandler: requireAuth }, async (request) => {
    const body = parseWith(profileUpdateSchema, request.body);
    return updateProfile(userId(request), body);
  });

  app.get('/api/me/addresses', { preHandler: requireAuth }, async (request) => {
    return { addresses: await listAddresses(userId(request)) };
  });

  app.post('/api/me/addresses', { preHandler: requireAuth }, async (request, reply) => {
    const body = parseWith(addressInputSchema, request.body);
    const address = await createAddress(userId(request), body);
    return reply.code(201).send({ address });
  });

  app.patch<{ Params: { id: string } }>('/api/me/addresses/:id', { preHandler: requireAuth }, async (request) => {
    const body = parseWith(addressInputSchema.partial(), request.body);
    const address = await updateAddress(userId(request), request.params.id, body);
    return { address };
  });

  app.delete<{ Params: { id: string } }>('/api/me/addresses/:id', { preHandler: requireAuth }, async (request) => {
    const addresses = await deleteAddress(userId(request), request.params.id);
    return { addresses };
  });

  app.post<{ Params: { id: string } }>('/api/me/addresses/:id/default', { preHandler: requireAuth }, async (request) => {
    const addresses = await setDefaultAddress(userId(request), request.params.id);
    return { addresses };
  });

  // Preference memory (derived from order history only; user-specific and deletable).
  app.get('/api/me/memory', { preHandler: requireAuth }, async (request) => {
    return getMemory(userId(request));
  });

  app.delete('/api/me/memory', { preHandler: requireAuth }, async (request) => {
    return deleteMemory(userId(request));
  });
}
