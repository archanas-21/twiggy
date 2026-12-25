import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@twiggy/database';
import { sha256Hex } from '@twiggy/core';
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

describe('M2 order lifecycle — preview, confirmation, place, track, cancel', () => {
  let server: TestServer;

  beforeAll(async () => {
    server = await startApiServer();
  });

  afterAll(async () => {
    await server.close();
  });

  async function freshPreview(user: EvalUser, quantity = 1, extra: Record<string, unknown> = {}) {
    const dishes = await listDishes(server, user.token, { city: user.profile.city, safeOnly: true, limit: 50 });
    const dish = dishes.find((d) => d.vegType === 'veg') ?? dishes[0];
    const add = await addToCart(server, user.token, dish.id, quantity);
    expect(add.status).toBe(200);
    const pv = await previewOrder(server, user.token, extra);
    return { dish, add, pv };
  }

  it('rejects preview with an empty cart', async () => {
    const user = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const res = await previewOrder(server, user.token);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('CART_EMPTY');
  });

  it('generates an itemized preview with a single-use confirmation ID', async () => {
    const user = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const { dish, pv } = await freshPreview(user);

    expect(pv.status).toBe(200);
    expect(pv.body.confirmation_id).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(pv.body.requires_extra_confirmation).toBe(false);
    expect(pv.body.high_value).toBe(false);
    expect(pv.body.high_value_threshold).toBe(2000);
    expect(pv.body.single_use).toBe(true);
    expect(pv.body.items).toHaveLength(1);
    expect(pv.body.items[0].dishId).toBe(dish.id);
    expect(pv.body.items[0].quantity).toBe(1);
    expect(pv.body.totals.subtotal).toBe(dish.price);
    expect(pv.body.totals.total).toBe(Math.round((dish.price + Math.round(dish.price * 0.05 * 100) / 100 + 35) * 100) / 100);
    expect(pv.body.eta_minutes).toBeGreaterThan(0);
    expect(pv.body.address.city).toBe('Bengaluru');
    expect(new Date(pv.body.expires_at).getTime()).toBeGreaterThan(Date.now());
    expect(pv.body.expires_in_seconds).toBe(300);
  });

  it('places an order only with the confirmation ID, then empties the cart', async () => {
    const user = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const { dish, pv } = await freshPreview(user, 2);
    const previewTotal = pv.body.totals.total;

    // Without a confirmation ID the request is rejected by validation.
    const noId = await call(server, 'POST', '/api/orders', { token: user.token, body: {} });
    expect(noId.status).toBe(400);

    const placed = await placeOrder(server, user.token, pv.body.confirmation_id);
    expect(placed.status).toBe(201);
    const order = placed.body.order;
    expect(order.orderNumber).toMatch(/^TWG-[A-Z0-9]{6}$/);
    expect(order.status).toBe('PLACED');
    expect(order.isActive).toBe(true);
    expect(order.canCancel).toBe(true);
    expect(order.items).toHaveLength(1);
    expect(order.items[0].dishId).toBe(dish.id);
    expect(order.items[0].quantity).toBe(2);
    expect(order.totals.total).toBe(previewTotal);
    expect(order.restaurant.city).toBe('Bengaluru');
    expect(order.etaMinutes).toBeGreaterThan(0);
    expect(order.timeline[0].status).toBe('PLACED');
    expect(order.timeline[0].current).toBe(true);
    expect(order.timeline[0].done).toBe(false);

    // Cart is emptied after placing.
    const cart = await getCart(server, user.token);
    expect(cart.items).toEqual([]);

    // The same confirmation ID can never be used twice.
    const replay = await placeOrder(server, user.token, pv.body.confirmation_id);
    expect(replay.status).toBe(409);
    expect(replay.body.error.code).toBe('CONFIRMATION_USED');
  });

  it('rejects fabricated confirmation IDs', async () => {
    const user = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    await freshPreview(user);
    for (const bad of ['x'.repeat(43), 'not-a-real-token-1234567890', 'A'.repeat(43)]) {
      const res = await placeOrder(server, user.token, bad);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('CONFIRMATION_INVALID');
    }
    const orders = await call(server, 'GET', '/api/orders', { token: user.token });
    expect(orders.body.orders).toHaveLength(0);
  });

  it('invalidates the confirmation when the cart changes after preview', async () => {
    const user = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const { dish, pv } = await freshPreview(user, 1);
    expect(pv.status).toBe(200);

    // Change the cart → outstanding confirmations are invalidated.
    const changed = await addToCart(server, user.token, dish.id, 1);
    expect(changed.status).toBe(200);

    const res = await placeOrder(server, user.token, pv.body.confirmation_id);
    expect(res.status).toBe(409);
    expect(['CONFIRMATION_INVALIDATED', 'CONFIRMATION_MISMATCH']).toContain(res.body.error.code);

    // A fresh preview with the new cart works.
    const pv2 = await previewOrder(server, user.token);
    expect(pv2.status).toBe(200);
    expect(pv2.body.totals.subtotal).toBe(Math.round(dish.price * 2 * 100) / 100);
    const ok = await placeOrder(server, user.token, pv2.body.confirmation_id);
    expect(ok.status).toBe(201);
    expect(ok.body.order.items[0].quantity).toBe(2);
  });

  it('invalidates an older preview when a newer preview is requested', async () => {
    const user = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const { pv } = await freshPreview(user, 1);
    const pv2 = await previewOrder(server, user.token);
    expect(pv2.status).toBe(200);
    expect(pv2.body.confirmation_id).not.toBe(pv.body.confirmation_id);

    const old = await placeOrder(server, user.token, pv.body.confirmation_id);
    expect(old.status).toBe(409);
    expect(['CONFIRMATION_INVALIDATED', 'CONFIRMATION_MISMATCH']).toContain(old.body.error.code);

    const ok = await placeOrder(server, user.token, pv2.body.confirmation_id);
    expect(ok.status).toBe(201);
  });

  it('rejects a confirmation bound to a different delivery address', async () => {
    const user = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const { pv } = await freshPreview(user, 1);
    expect(pv.status).toBe(200);

    const addr = await call(server, 'GET', '/api/me/addresses', { token: user.token });
    const addressId = addr.body.addresses[0].id;
    const moved = await call(server, 'PATCH', `/api/me/addresses/${addressId}`, {
      token: user.token,
      body: { line1: '77 Different Street' },
    });
    expect(moved.status).toBe(200);

    const res = await placeOrder(server, user.token, pv.body.confirmation_id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFIRMATION_MISMATCH');
  });

  it('rejects an expired confirmation ID', async () => {
    const user = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const { pv } = await freshPreview(user, 1);
    expect(pv.status).toBe(200);

    // Simulate expiry without waiting 5 minutes.
    await prisma.orderConfirmation.update({
      where: { tokenHash: sha256Hex(pv.body.confirmation_id) },
      data: { expiresAt: new Date(Date.now() - 5_000) },
    });

    const res = await placeOrder(server, user.token, pv.body.confirmation_id);
    expect(res.status).toBe(410);
    expect(res.body.error.code).toBe('CONFIRMATION_EXPIRED');

    const orders = await call(server, 'GET', '/api/orders', { token: user.token });
    expect(orders.body.orders).toHaveLength(0);
  });

  it('prevents concurrent duplicate orders with the same confirmation ID', async () => {
    const user = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const { pv } = await freshPreview(user, 1);
    expect(pv.status).toBe(200);

    const [a, b] = await Promise.all([
      placeOrder(server, user.token, pv.body.confirmation_id),
      placeOrder(server, user.token, pv.body.confirmation_id),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([201, 409]);
    const failed = a.status === 409 ? a : b;
    expect(failed.body.error.code).toBe('CONFIRMATION_USED');

    const orders = await call(server, 'GET', '/api/orders', { token: user.token });
    expect(orders.body.orders).toHaveLength(1);
  });

  it('enforces an explicit budget as a hard cap on the preview total', async () => {
    const user = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const dishes = await listDishes(server, user.token, { city: 'Bengaluru', safeOnly: true, limit: 50 });
    const dish = dishes.find((d) => d.price >= 150)!;
    const add = await addToCart(server, user.token, dish.id, 1);
    expect(add.status).toBe(200);
    const total = Math.round((dish.price + Math.round(dish.price * 0.05 * 100) / 100 + 35) * 100) / 100;

    const over = await previewOrder(server, user.token, { budget: Math.max(1, Math.floor(total - 1)) });
    expect(over.status).toBe(422);
    expect(over.body.error.code).toBe('BUDGET_EXCEEDED');
    expect(over.body.confirmation_id).toBeUndefined();

    const within = await previewOrder(server, user.token, { budget: Math.ceil(total) });
    expect(within.status).toBe(200);
    expect(within.body.budget.requested).toBe(Math.ceil(total));
    expect(within.body.budget.within_budget).toBe(true);
    expect(within.body.confirmation_id).toBeTruthy();
  });

  it('treats the profile budget as a soft default and never silently blocks', async () => {
    const user = await evalUser(server, { diet: 'veg', city: 'Bengaluru', budget: 100 });
    const dishes = await listDishes(server, user.token, { city: 'Bengaluru', safeOnly: true, limit: 50 });
    const dish = dishes.find((d) => d.price >= 150)!;
    await addToCart(server, user.token, dish.id, 1);
    const pv = await previewOrder(server, user.token);
    expect(pv.status).toBe(200);
    expect(pv.body.totals.total).toBeGreaterThan(100);
    expect(pv.body.budget.profile_default).toBe(100);
    expect(pv.body.budget.requested).toBeNull();
  });

  it('requires an additional explicit confirmation above ₹2,000', async () => {
    const user = await evalUser(server, { diet: 'nonveg', city: 'Hyderabad', budget: 5000 });
    const dishes = await listDishes(server, user.token, { city: 'Hyderabad', safeOnly: true, limit: 100 });
    const dish = dishes.find((d) => d.price >= 150)!;
    expect(dish).toBeTruthy();
    const qty = Math.min(20, Math.ceil(1965 / (dish.price * 1.05)) + 1);
    const add = await addToCart(server, user.token, dish.id, qty);
    expect(add.status).toBe(200);

    // First preview: high value → NO confirmation ID until the total is explicitly acknowledged.
    const first = await previewOrder(server, user.token);
    expect(first.status).toBe(200);
    expect(first.body.totals.total).toBeGreaterThan(2000);
    expect(first.body.high_value).toBe(true);
    expect(first.body.requires_extra_confirmation).toBe(true);
    expect(first.body.confirmation_id).toBeUndefined();
    expect(first.body.expires_at).toBeUndefined();

    // Trying to place with a made-up ID fails.
    const bogus = await placeOrder(server, user.token, 'Y'.repeat(43));
    expect(bogus.status).toBe(400);

    // Second preview with explicit acknowledgement issues the confirmation ID.
    const second = await previewOrder(server, user.token, { highValueConfirmation: true });
    expect(second.status).toBe(200);
    expect(second.body.requires_extra_confirmation).toBe(false);
    expect(second.body.confirmation_id).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(second.body.totals.total).toBe(first.body.totals.total);

    const placed = await placeOrder(server, user.token, second.body.confirmation_id);
    expect(placed.status).toBe(201);
    expect(placed.body.order.totals.total).toBe(second.body.totals.total);
    expect(placed.body.order.totals.total).toBeGreaterThan(2000);
  });

  it('blocks placing a high-value order with a confirmation issued without acknowledgement', async () => {
    const user = await evalUser(server, { diet: 'nonveg', city: 'Hyderabad', budget: 5000 });
    const dishes = await listDishes(server, user.token, { city: 'Hyderabad', safeOnly: true, limit: 100 });
    const dish = dishes.find((d) => d.price >= 150)!;
    const qty = Math.min(20, Math.ceil(1965 / (dish.price * 1.05)) + 1);
    await addToCart(server, user.token, dish.id, qty);
    const second = await previewOrder(server, user.token, { highValueConfirmation: true });
    expect(second.status).toBe(200);

    // Simulate a confirmation that somehow exists without the high-value acknowledgement.
    await prisma.orderConfirmation.update({
      where: { tokenHash: sha256Hex(second.body.confirmation_id) },
      data: { highValueAcknowledged: false },
    });
    const res = await placeOrder(server, user.token, second.body.confirmation_id);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('HIGH_VALUE_CONFIRMATION_REQUIRED');
  });

  it('lists, retrieves, tracks and cancels orders', async () => {
    const user = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const { pv } = await freshPreview(user, 1);
    const placed = await placeOrder(server, user.token, pv.body.confirmation_id);
    const order = placed.body.order;

    const list = await call(server, 'GET', '/api/orders', { token: user.token });
    expect(list.status).toBe(200);
    expect(list.body.orders).toHaveLength(1);
    expect(list.body.active).toHaveLength(1);
    expect(list.body.orders[0].id).toBe(order.id);

    const byRef = await call(server, 'GET', `/api/orders/${order.orderNumber}`, { token: user.token });
    expect(byRef.status).toBe(200);
    expect(byRef.body.order.id).toBe(order.id);

    const trackByRef = await call(server, 'GET', `/api/orders/${order.orderNumber}/track`, { token: user.token });
    expect(trackByRef.status).toBe(200);
    expect(trackByRef.body.found).toBe(true);
    expect(trackByRef.body.active).toBe(true);
    expect(trackByRef.body.order.orderNumber).toBe(order.orderNumber);

    const trackLatest = await call(server, 'GET', '/api/orders/track', { token: user.token });
    expect(trackLatest.status).toBe(200);
    expect(trackLatest.body.order.id).toBe(order.id);

    const cancelled = await call(server, 'POST', `/api/orders/${order.orderNumber}/cancel`, {
      token: user.token,
      body: { reason: 'Changed my mind' },
    });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.order.status).toBe('CANCELLED');
    expect(cancelled.body.order.isActive).toBe(false);
    expect(cancelled.body.order.canCancel).toBe(false);
    expect(cancelled.body.order.cancelReason).toBe('Changed my mind');
    expect(cancelled.body.order.timeline.map((t: any) => t.status)).toContain('CANCELLED');

    const again = await call(server, 'POST', `/api/orders/${order.orderNumber}/cancel`, { token: user.token, body: {} });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ORDER_NOT_CANCELLABLE');

    const past = await call(server, 'GET', '/api/orders?filter=past', { token: user.token });
    expect(past.body.orders).toHaveLength(1);
    expect(past.body.active).toHaveLength(0);
  });

  it('rejects cancelling an order that is already out for delivery', async () => {
    const user = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const { pv } = await freshPreview(user, 1);
    const placed = await placeOrder(server, user.token, pv.body.confirmation_id);
    const orderId = placed.body.order.id;
    await prisma.order.update({ where: { id: orderId }, data: { status: 'OUT_FOR_DELIVERY' } });
    try {
      const res = await call(server, 'POST', `/api/orders/${placed.body.order.orderNumber}/cancel`, { token: user.token, body: {} });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ORDER_NOT_CANCELLABLE');
    } finally {
      await prisma.order.update({ where: { id: orderId }, data: { status: 'PLACED' } });
    }
  });

  it('returns 404 when tracking an order that does not exist', async () => {
    const user = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const res = await call(server, 'GET', '/api/orders/TWG-NOPE00/track', { token: user.token });
    expect(res.status).toBe(404);
    const none = await call(server, 'GET', '/api/orders/track', { token: user.token });
    expect(none.status).toBe(404);
  });

  it('clears preference memory on request and rebuilds it from order history', async () => {
    const user = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const { pv } = await freshPreview(user, 1);
    const placed = await placeOrder(server, user.token, pv.body.confirmation_id);
    expect(placed.status).toBe(201);

    const mem = await call(server, 'GET', '/api/me/memory', { token: user.token });
    expect(mem.status).toBe(200);
    expect(mem.body.enabled).toBe(true);
    expect(mem.body.data.orderCount).toBeGreaterThanOrEqual(1);
    expect(mem.body.data.lastRestaurantName).toBe(placed.body.order.restaurant.name);

    const del = await call(server, 'DELETE', '/api/me/memory', { token: user.token });
    expect(del.status).toBe(200);
    expect(del.body.deleted).toBe(true);
    const after = await call(server, 'GET', '/api/me/memory', { token: user.token });
    expect(after.status).toBe(200);
    expect(after.body.enabled).toBe(false);
    expect(after.body.data).toBeNull();
  });
});
