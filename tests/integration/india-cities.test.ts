import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@twiggy/database';
import { CITY_CENTERS } from '@twiggy/shared';
import { haversineKm } from '@twiggy/core';
import { addToCart, call, evalUser, placeOrder, previewOrder, startApiServer, type TestServer } from '../helpers';

const SAMPLE_NEW_CITIES = ['Kolkata', 'Jaipur', 'Kochi', 'Guwahati', 'Srinagar', 'Port Blair'];

describe('India-wide city coverage — generated catalog is orderable in every city', () => {
  let server: TestServer;

  beforeAll(async () => {
    server = await startApiServer();
  });

  afterAll(async () => {
    await server.close();
  });

  it('exposes every supported city in /api/meta and has restaurants seeded in each of them', async () => {
    const meta = await call(server, 'GET', '/api/meta');
    expect(meta.status).toBe(200);
    expect(meta.body.cities.map((c: { name: string }) => c.name).sort()).toEqual(Object.keys(CITY_CENTERS).sort());

    const grouped = await prisma.restaurant.groupBy({ by: ['city'], _count: { _all: true } });
    const counts = new Map(grouped.map((g) => [g.city.trim().toLowerCase(), g._count._all]));
    for (const city of Object.keys(CITY_CENTERS)) {
      expect(counts.get(city.toLowerCase()) ?? 0, city).toBeGreaterThanOrEqual(8);
    }
  });

  for (const city of SAMPLE_NEW_CITIES) {
    it(`${city}: listing, menu, add-to-cart and preview work end to end`, async () => {
      const user = await evalUser(server, { diet: 'veg', city });

      const list = await call(server, 'GET', `/api/restaurants?city=${encodeURIComponent(city)}&openNow=true&limit=50`, {
        token: user.token,
      });
      expect(list.status).toBe(200);
      expect(list.body.total).toBeGreaterThanOrEqual(8);
      expect(list.body.items.length).toBeGreaterThanOrEqual(8);
      for (const r of list.body.items) {
        expect(r.city).toBe(city);
        expect(r.isOpen).toBe(true);
        expect(r.distanceKm).toBeLessThan(25);
      }
      const restaurant = list.body.items[0];

      const menu = await call(server, 'GET', `/api/restaurants/${restaurant.id}/menu`, { token: user.token });
      expect(menu.status).toBe(200);
      expect(menu.body.dishes.length).toBeGreaterThan(0);
      expect(menu.body.safeDishCount).toBeGreaterThan(0);
      const dish = menu.body.dishes.find((d: { safe: boolean; available: boolean }) => d.safe && d.available);
      expect(dish, `safe dish in ${city}`).toBeTruthy();

      const added = await addToCart(server, user.token, dish.id, 1);
      expect(added.status, added.raw).toBe(200);
      expect(added.body.cart.items).toHaveLength(1);
      expect(added.body.cart.restaurant.city).toBe(city);
      expect(added.body.cart.address.city).toBe(city);

      const pv = await previewOrder(server, user.token);
      expect(pv.status, pv.raw).toBe(200);
      expect(pv.body.confirmation_id).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(pv.body.address.city).toBe(city);
    });
  }

  it('places a real order in a generated city (Kolkata)', async () => {
    const user = await evalUser(server, { diet: 'veg', city: 'Kolkata' });
    const list = await call(server, 'GET', '/api/restaurants?city=Kolkata&openNow=true&limit=50', { token: user.token });
    const restaurant = list.body.items[0];
    const menu = await call(server, 'GET', `/api/restaurants/${restaurant.id}/menu`, { token: user.token });
    const dish = menu.body.dishes.find((d: { safe: boolean; available: boolean }) => d.safe && d.available);
    expect((await addToCart(server, user.token, dish.id, 1)).status).toBe(200);
    const pv = await previewOrder(server, user.token);
    expect(pv.status).toBe(200);
    const placed = await placeOrder(server, user.token, pv.body.confirmation_id);
    expect(placed.status, placed.raw).toBe(201);
    expect(placed.body.order.restaurant.city).toBe('Kolkata');
    expect(placed.body.order.address.city).toBe('Kolkata');
  });

  it('blocks add-to-cart for a fresh signup until an address is saved, then succeeds (onboarding fix)', async () => {
    const signup = await call(server, 'POST', '/api/auth/signup', {
      body: { email: `newuser-${Date.now()}@twiggy.test`, password: 'Str0ngPass!23', name: 'New User' },
    });
    expect(signup.status).toBe(201);
    const token = signup.body.token as string;

    // Onboarding step 1: profile PATCH sets the city to a newly supported one.
    const patched = await call(server, 'PATCH', '/api/me', { token, body: { city: 'Kochi' } });
    expect(patched.status).toBe(200);

    const dishes = await call(server, 'GET', '/api/dishes?city=Kochi&safeOnly=true&limit=20', { token });
    expect(dishes.status).toBe(200);
    expect(dishes.body.items.length).toBeGreaterThan(0);
    const dish = dishes.body.items[0];

    // Without an address the backend refuses — with a clear, actionable message.
    const blocked = await addToCart(server, token, dish.id, 1);
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.code).toBe('VALIDATION_ERROR');
    expect(blocked.body.error.message).toMatch(/delivery address/i);

    // Onboarding step 2: the address collected on the onboarding form.
    const created = await call(server, 'POST', '/api/me/addresses', {
      token,
      body: { label: 'Home', line1: '12 Marine Drive', area: 'Marine Drive', city: 'Kochi' },
    });
    expect(created.status).toBe(201);
    expect(created.body.address.isDefault).toBe(true);
    expect(created.body.address.city).toBe('Kochi');
    expect(haversineKm({ lat: created.body.address.lat, lng: created.body.address.lng }, CITY_CENTERS.Kochi)).toBeLessThan(0.5);

    const added = await addToCart(server, token, dish.id, 1);
    expect(added.status, added.raw).toBe(200);
    expect(added.body.cart.items).toHaveLength(1);
  });
});
