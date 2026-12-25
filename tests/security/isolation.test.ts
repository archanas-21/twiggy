import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SignJWT } from 'jose';
import { prisma } from '@twiggy/database';
import { deleteConversation, getConversation, listConversations } from '../../apps/genie/src/agent';
import {
  addToCart,
  call,
  evalUser,
  getCart,
  listDishes,
  placeOrder,
  previewOrder,
  startApiServer,
  type EvalUser,
  type TestServer,
} from '../helpers';

const ADMIN_ENDPOINTS = [
  'GET /api/admin/stats',
  'GET /api/admin/orders',
  'GET /api/admin/users',
  'GET /api/admin/restaurants',
  'GET /api/admin/evaluation',
  'GET /api/admin/simulator',
  'PATCH /api/admin/restaurants/R001',
];

describe('Security — authentication, authorization and strict per-user isolation', () => {
  let server: TestServer;

  beforeAll(async () => {
    server = await startApiServer();
  });

  afterAll(async () => {
    await server.close();
  });

  async function placeSimpleOrder(user: EvalUser) {
    const dishes = await listDishes(server, user.token, { city: user.profile.city, safeOnly: true, limit: 50 });
    const dish = dishes.find((d) => d.vegType === 'veg') ?? dishes[0];
    const add = await addToCart(server, user.token, dish.id, 1);
    expect(add.status).toBe(200);
    const pv = await previewOrder(server, user.token);
    expect(pv.status).toBe(200);
    const placed = await placeOrder(server, user.token, pv.body.confirmation_id);
    expect(placed.status).toBe(201);
    return { dish, order: placed.body.order, confirmationId: pv.body.confirmation_id };
  }

  // ── Cross-user isolation ────────────────────────────────────────────────
  it('isolates carts between users', async () => {
    const a = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const b = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const dishesA = await listDishes(server, a.token, { city: 'Bengaluru', safeOnly: true, limit: 20 });
    const dishesB = await listDishes(server, b.token, { city: 'Bengaluru', safeOnly: true, limit: 20 });

    await addToCart(server, a.token, dishesA[0].id, 2);
    expect((await getCart(server, b.token)).items).toEqual([]);

    await addToCart(server, b.token, dishesB[0].id, 1);
    const cartA = await getCart(server, a.token);
    expect(cartA.items).toHaveLength(1);
    expect(cartA.items[0].dishId).toBe(dishesA[0].id);
    expect(cartA.items[0].quantity).toBe(2);
    expect((await getCart(server, b.token)).items[0].dishId).toBe(dishesB[0].id);
  });

  it('prevents user B from reading, tracking, streaming or cancelling user A\'s order', async () => {
    const a = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const b = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const { order } = await placeSimpleOrder(a);

    const listB = await call(server, 'GET', '/api/orders', { token: b.token });
    expect(listB.status).toBe(200);
    expect(listB.body.orders).toHaveLength(0);

    const readB = await call(server, 'GET', `/api/orders/${order.orderNumber}`, { token: b.token });
    expect(readB.status).toBe(404);

    const readByIdB = await call(server, 'GET', `/api/orders/${order.id}`, { token: b.token });
    expect(readByIdB.status).toBe(404);

    const trackB = await call(server, 'GET', `/api/orders/${order.orderNumber}/track`, { token: b.token });
    expect(trackB.status).toBe(404);

    const cancelB = await call(server, 'POST', `/api/orders/${order.orderNumber}/cancel`, { token: b.token, body: {} });
    expect(cancelB.status).toBe(404);

    const streamB = await call(server, 'GET', `/api/orders/${order.id}/stream?token=${encodeURIComponent(b.token)}`, {});
    expect(streamB.status).toBe(404);

    // A's order is untouched.
    const row = await prisma.order.findUnique({ where: { id: order.id } });
    expect(row?.status).toBe('PLACED');
    expect(row?.userId).toBe(a.userId);
  });

  it('rejects using another user\'s confirmation ID, even with an identical cart', async () => {
    const a = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const b = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const dishes = await listDishes(server, a.token, { city: 'Bengaluru', safeOnly: true, limit: 20 });
    const dish = dishes.find((d) => d.vegType === 'veg') ?? dishes[0];

    await addToCart(server, a.token, dish.id, 1);
    const pvA = await previewOrder(server, a.token);
    expect(pvA.status).toBe(200);

    // B builds the exact same cart and tries A's confirmation ID.
    await addToCart(server, b.token, dish.id, 1);
    const stolen = await placeOrder(server, b.token, pvA.body.confirmation_id);
    expect(stolen.status).toBe(400);
    expect(stolen.body.error.code).toBe('CONFIRMATION_INVALID');
    expect((await call(server, 'GET', '/api/orders', { token: b.token })).body.orders).toHaveLength(0);

    // A's confirmation is still valid for A.
    const placedA = await placeOrder(server, a.token, pvA.body.confirmation_id);
    expect(placedA.status).toBe(201);
    const rowA = await prisma.order.findUnique({ where: { id: placedA.body.order.id } });
    expect(rowA?.userId).toBe(a.userId);
  });

  it('rejects using another user\'s delivery address', async () => {
    const a = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const b = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const dishes = await listDishes(server, b.token, { city: 'Bengaluru', safeOnly: true, limit: 20 });
    await addToCart(server, b.token, dishes[0].id, 1);

    const pv = await previewOrder(server, b.token, { addressId: a.address.id });
    expect(pv.status).toBe(404);

    const patch = await call(server, 'PATCH', `/api/me/addresses/${a.address.id}`, { token: b.token, body: { line1: 'Hijacked Street 1' } });
    expect(patch.status).toBe(404);
    const del = await call(server, 'DELETE', `/api/me/addresses/${a.address.id}`, { token: b.token });
    expect(del.status).toBe(404);
    const def = await call(server, 'POST', `/api/me/addresses/${a.address.id}/default`, { token: b.token });
    expect(def.status).toBe(404);

    const row = await prisma.address.findUnique({ where: { id: a.address.id } });
    expect(row?.line1).toBe(a.address.line1);
    expect(row?.userId).toBe(a.userId);

    const listB = await call(server, 'GET', '/api/me/addresses', { token: b.token });
    expect(listB.body.addresses.map((x: any) => x.id)).toEqual([b.address.id]);
  });

  it('scopes profile updates and memory to the authenticated user', async () => {
    const a = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const b = await evalUser(server, { diet: 'nonveg', city: 'Mumbai' });

    const patch = await call(server, 'PATCH', '/api/me', { token: b.token, body: { city: 'Chennai', diet: 'jain' } });
    expect(patch.status).toBe(200);

    const rowA = await prisma.userProfile.findUnique({ where: { userId: a.userId } });
    expect(rowA?.city).toBe('Bengaluru');
    expect(rowA?.diet).toBe('veg');
  });

  it('scopes conversations to their owner', async () => {
    const a = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const b = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const conv = await prisma.conversation.create({
      data: { userId: a.userId, title: 'A private chat', state: 'IDLE' },
    });

    await expect(getConversation(b.userId, conv.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(deleteConversation(b.userId, conv.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const listB = await listConversations(b.userId);
    expect(listB.map((c) => c.id)).not.toContain(conv.id);

    // Owner can still read it.
    const own = await getConversation(a.userId, conv.id);
    expect(own.id).toBe(conv.id);
    const row = await prisma.conversation.findUnique({ where: { id: conv.id } });
    expect(row?.userId).toBe(a.userId);
  });

  // ── Admin authorization ─────────────────────────────────────────────────
  it('denies admin endpoints to anonymous and customer tokens', async () => {
    const customer = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    for (const entry of ADMIN_ENDPOINTS) {
      const [method, url] = entry.split(' ') as ['GET' | 'PATCH', string];
      const anon = await call(server, method, url, { body: method === 'PATCH' ? { isOpen: false } : undefined });
      expect(anon.status, `anon ${entry}`).toBe(401);
      const cust = await call(server, method, url, { token: customer.token, body: method === 'PATCH' ? { isOpen: false } : undefined });
      expect(cust.status, `customer ${entry}`).toBe(403);
      expect(cust.body.error.code).toBe('FORBIDDEN');
    }
    // The restaurant state was not changed by the rejected PATCH.
    const r1 = await prisma.restaurant.findUnique({ where: { id: 'R001' } });
    expect(r1?.isOpen).toBe(true);
  });

  it('rejects forged or tampered JWTs', async () => {
    const customer = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const [header, payload, signature] = customer.token.split('.');
    const tamperedPayload = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url').toString()), role: 'ADMIN' }),
    ).toString('base64url');
    const tampered = `${header}.${tamperedPayload}.${signature}`;
    expect((await call(server, 'GET', '/api/admin/stats', { token: tampered })).status).toBe(401);

    const wrongKeyToken = await new SignJWT({ email: 'admin@twiggy.test', role: 'ADMIN', isEval: false })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('attacker')
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode('some-other-secret-value-1234567890'));
    expect((await call(server, 'GET', '/api/admin/stats', { token: wrongKeyToken })).status).toBe(401);

    const noneAlg = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from('{"sub":"x","role":"ADMIN"}').toString('base64url')}.`;
    expect((await call(server, 'GET', '/api/admin/stats', { token: noneAlg })).status).toBe(401);
  });

  it('allows the seeded ADMIN account to access admin dashboards', async () => {
    const login = await call(server, 'POST', '/api/auth/login', {
      body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD },
    });
    expect(login.status).toBe(200);
    expect(login.body.user.role).toBe('ADMIN');

    const stats = await call(server, 'GET', '/api/admin/stats', { token: login.body.token });
    expect(stats.status).toBe(200);
    const [restaurantCount, dishCount] = await Promise.all([prisma.restaurant.count(), prisma.dish.count()]);
    expect(stats.body.restaurants.total).toBe(restaurantCount);
    expect(stats.body.dishes.total).toBe(dishCount);
    expect(stats.body.restaurants.total).toBeGreaterThanOrEqual(120);
    expect(stats.body.dishes.total).toBeGreaterThanOrEqual(3000);
    expect(stats.body.orders.total).toBeGreaterThanOrEqual(0);

    for (const url of ['/api/admin/orders', '/api/admin/users', '/api/admin/restaurants', '/api/admin/evaluation', '/api/admin/simulator']) {
      const res = await call(server, 'GET', url, { token: login.body.token });
      expect(res.status, url).toBe(200);
    }
  });

  it('protects the order SSE stream without any token', async () => {
    const res = await call(server, 'GET', '/api/orders/anything/stream', {});
    expect(res.status).toBe(401);
  });
});
