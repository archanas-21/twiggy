import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addToCart, call, evalUser, listDishes, placeOrder, previewOrder, startApiServer, type TestServer } from '../helpers';

describe('API hardening — CORS allowlist and SSE stream tickets', () => {
  let server: TestServer;

  beforeAll(async () => {
    server = await startApiServer();
  });

  afterAll(async () => {
    await server.close();
  });

  async function placeSimpleOrder() {
    const user = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const dishes = await listDishes(server, user.token, { city: user.profile.city, safeOnly: true, limit: 50 });
    const dish = dishes.find((d) => d.vegType === 'veg') ?? dishes[0];
    const add = await addToCart(server, user.token, dish.id, 1);
    expect(add.status).toBe(200);
    const pv = await previewOrder(server, user.token, {});
    expect(pv.status).toBe(200);
    const placed = await placeOrder(server, user.token, pv.body.confirmation_id);
    expect(placed.status).toBe(201);
    return { user, order: placed.body.order };
  }

  it('echoes Access-Control-Allow-Origin only for allowed origins', async () => {
    const allowed = await fetch(`${server.baseUrl}/health`, { headers: { Origin: 'http://localhost:3000' } });
    expect(allowed.headers.get('access-control-allow-origin')).toBe('http://localhost:3000');

    const evil = await fetch(`${server.baseUrl}/health`, { headers: { Origin: 'https://evil.example' } });
    expect(evil.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('does not grant CORS on a preflight from a foreign origin', async () => {
    const res = await fetch(`${server.baseUrl}/api/auth/login`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://evil.example',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type',
      },
    });
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('mints a short-lived stream ticket for the order owner and streams with it', async () => {
    const { user, order } = await placeSimpleOrder();

    const noAuth = await call(server, 'POST', `/api/orders/${order.id}/stream-ticket`, {});
    expect(noAuth.status).toBe(401);

    const foreign = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const foreignRes = await call(server, 'POST', `/api/orders/${order.id}/stream-ticket`, { token: foreign.token });
    expect(foreignRes.status).toBe(404);

    const minted = await call(server, 'POST', `/api/orders/${order.id}/stream-ticket`, { token: user.token });
    expect(minted.status).toBe(200);
    expect(minted.body.ticket).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(minted.body.orderId).toBe(order.id);
    expect(minted.body.expiresInSeconds).toBeLessThanOrEqual(120);

    const ac = new AbortController();
    try {
      const stream = await fetch(`${server.baseUrl}/api/orders/${order.id}/stream?ticket=${encodeURIComponent(minted.body.ticket)}`, {
        signal: ac.signal,
      });
      expect(stream.status).toBe(200);
      const reader = stream.body!.getReader();
      const { value } = await reader.read();
      expect(new TextDecoder().decode(value)).toContain('event: status');
      await reader.cancel().catch(() => undefined);
    } finally {
      ac.abort();
    }
  });

  it('rejects a ticket bound to a different order and refuses tickets as bearer tokens', async () => {
    const { user, order: orderA } = await placeSimpleOrder();
    const { order: orderB } = await placeSimpleOrder();

    const minted = await call(server, 'POST', `/api/orders/${orderA.id}/stream-ticket`, { token: user.token });
    expect(minted.status).toBe(200);
    const ticket = minted.body.ticket as string;

    const wrongOrder = await call(server, 'GET', `/api/orders/${orderB.id}/stream?ticket=${encodeURIComponent(ticket)}`, {});
    expect(wrongOrder.status).toBe(401);

    const asBearer = await call(server, 'GET', '/api/me', { token: ticket });
    expect(asBearer.status).toBe(401);

    const bogus = await call(server, 'GET', `/api/orders/${orderA.id}/stream?ticket=not-a-real-ticket`, {});
    expect(bogus.status).toBe(401);
  });
});
