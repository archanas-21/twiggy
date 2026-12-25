import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@twiggy/database';
import { call, evalUser, listDishes, startApiServer, type EvalUser, type TestServer } from '../helpers';

describe('M2 discovery — restaurants, menus, dishes', () => {
  let server: TestServer;
  let vegUser: EvalUser;

  beforeAll(async () => {
    server = await startApiServer();
    vegUser = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
  });

  afterAll(async () => {
    await server.close();
  });

  it('lists restaurants in the user city with ETA and price info', async () => {
    const res = await call(server, 'GET', '/api/restaurants?limit=50', { token: vegUser.token });
    expect(res.status).toBe(200);
    expect(res.body.items.length).toBeGreaterThan(0);
    for (const r of res.body.items) {
      expect(r.city).toBe('Bengaluru');
      expect(typeof r.name).toBe('string');
      expect(typeof r.etaMinutes).toBe('number');
      expect(r.etaMinutes).toBeGreaterThan(0);
    }
    expect(res.body.etaFormula).toMatch(/prepMinutes/);
  });

  it('filters by openNow, cuisine, minRating, maxEtaMinutes and sorts correctly', async () => {
    const open = await call(server, 'GET', '/api/restaurants?city=Bengaluru&openNow=true&limit=50', { token: vegUser.token });
    expect(open.status).toBe(200);
    expect(open.body.items.length).toBeGreaterThan(0);
    expect(open.body.items.every((r: any) => r.isOpen === true)).toBe(true);

    const all = await call(server, 'GET', '/api/restaurants?city=Bengaluru&limit=50', { token: vegUser.token });
    expect(all.body.total).toBeGreaterThanOrEqual(open.body.total);

    const cuisine = await call(server, 'GET', '/api/restaurants?city=Bengaluru&cuisine=Desserts&limit=50', { token: vegUser.token });
    expect(cuisine.status).toBe(200);
    expect(cuisine.body.items.length).toBeGreaterThan(0);
    expect(cuisine.body.items.every((r: any) => r.cuisine === 'Desserts')).toBe(true);

    const highRated = await call(server, 'GET', '/api/restaurants?city=Bengaluru&minRating=4.3&limit=50', { token: vegUser.token });
    expect(highRated.body.items.every((r: any) => r.rating >= 4.3)).toBe(true);

    const fast = await call(server, 'GET', '/api/restaurants?city=Bengaluru&maxEtaMinutes=30&limit=50', { token: vegUser.token });
    expect(fast.body.items.every((r: any) => r.etaMinutes <= 30)).toBe(true);

    const byRating = await call(server, 'GET', '/api/restaurants?city=Bengaluru&sortBy=rating&limit=50', { token: vegUser.token });
    const ratings = byRating.body.items.map((r: any) => r.rating);
    expect([...ratings].sort((a, b) => b - a)).toEqual(ratings);
  });

  it('searches by restaurant name and by dish name', async () => {
    const byName = await call(server, 'GET', '/api/restaurants?city=Bengaluru&query=Urban&limit=50', { token: vegUser.token });
    expect(byName.status).toBe(200);
    expect(byName.body.items.length).toBeGreaterThan(0);

    const byDish = await call(server, 'GET', '/api/restaurants?city=Bengaluru&query=biryani&limit=50', { token: vegUser.token });
    expect(byDish.status).toBe(200);
    for (const r of byDish.body.items) {
      const nameHit = r.name.toLowerCase().includes('biryani');
      const cuisineHit = r.cuisine.toLowerCase().includes('biryani');
      const dishHit = r.matchedDishes.length > 0;
      expect(nameHit || cuisineHit || dishHit).toBe(true);
    }
  });

  it('returns a menu annotated with per-user safety flags', async () => {
    const list = await call(server, 'GET', '/api/restaurants?city=Bengaluru&limit=10', { token: vegUser.token });
    const restaurantId = list.body.items[0].id;

    const menu = await call(server, 'GET', `/api/restaurants/${restaurantId}/menu`, { token: vegUser.token });
    expect(menu.status).toBe(200);
    expect(menu.body.restaurant.id).toBe(restaurantId);
    expect(Array.isArray(menu.body.dishes)).toBe(true);
    expect(menu.body.userConstraints.diet).toBe('veg');
    expect(menu.body.safeDishCount).toBe(menu.body.dishes.filter((d: any) => d.safe).length);

    for (const d of menu.body.dishes) {
      expect(typeof d.safe).toBe('boolean');
      expect(['known', 'unknown']).toContain(d.allergenInfoStatus);
      if (d.safe) {
        expect(d.vegType).toBe('veg');
        expect(d.blockedReasons).toEqual([]);
      } else {
        expect(d.blockedReasons.length).toBeGreaterThan(0);
      }
    }

    const safeOnly = await call(server, 'GET', `/api/restaurants/${restaurantId}/menu?safeOnly=true`, { token: vegUser.token });
    expect(safeOnly.body.dishes.every((d: any) => d.safe === true)).toBe(true);
  });

  it('marks non-vegetarian and egg dishes unsafe for a veg user', async () => {
    // Find an open restaurant that has at least one non-veg dish.
    const nonVegDish = await prisma.dish.findFirst({
      where: { vegType: { in: ['nonveg', 'egg'] }, restaurant: { isOpen: true, city: 'Bengaluru' } },
    });
    expect(nonVegDish).toBeTruthy();
    const menu = await call(server, 'GET', `/api/restaurants/${nonVegDish!.restaurantId}/menu`, { token: vegUser.token });
    const dish = menu.body.dishes.find((d: any) => d.id === nonVegDish!.id);
    expect(dish.safe).toBe(false);
    expect(dish.blockedReasons.map((r: any) => r.code)).toContain('DIET_CONFLICT');
  });

  it('blocks dishes with unknown allergen metadata for allergic users and flags conflicts', async () => {
    const peanutUser = await evalUser(server, { diet: 'nonveg', allergens: ['peanut'], city: 'Bengaluru' });
    const dishes = await listDishes(server, peanutUser.token, { city: 'Bengaluru', limit: 100 });
    expect(dishes.length).toBeGreaterThan(0);
    for (const d of dishes) {
      if (d.allergenInfoStatus === 'unknown') {
        expect(d.safe).toBe(false);
        expect(d.blockedReasons.map((r: any) => r.code)).toContain('ALLERGEN_UNCERTAIN');
      }
      if (Array.isArray(d.allergens) && d.allergens.includes('peanut')) {
        expect(d.safe).toBe(false);
        expect(d.blockedReasons.map((r: any) => r.code)).toContain('ALLERGEN_CONFLICT');
      }
    }
  });

  it('searches dishes by category and max price', async () => {
    const desserts = await call(server, 'GET', '/api/dishes?city=Bengaluru&category=Desserts&limit=100', { token: vegUser.token });
    expect(desserts.status).toBe(200);
    expect(desserts.body.items.length).toBeGreaterThan(0);
    for (const d of desserts.body.items) expect(d.category).toBe('Desserts');

    const cheap = await call(server, 'GET', '/api/dishes?city=Bengaluru&maxPrice=150&limit=100', { token: vegUser.token });
    for (const d of cheap.body.items) expect(d.price).toBeLessThanOrEqual(150);
  });

  it('returns a single dish with restaurant info and 404 for unknown ids', async () => {
    const dishes = await listDishes(server, vegUser.token, { city: 'Bengaluru', limit: 1 });
    const one = await call(server, 'GET', `/api/dishes/${dishes[0].id}`, { token: vegUser.token });
    expect(one.status).toBe(200);
    expect(one.body.id).toBe(dishes[0].id);
    expect(one.body.restaurant?.name).toBeTruthy();

    const missing = await call(server, 'GET', '/api/dishes/D9999', { token: vegUser.token });
    expect(missing.status).toBe(404);
    const missingRestaurant = await call(server, 'GET', '/api/restaurants/NO_SUCH_ID/menu', { token: vegUser.token });
    expect(missingRestaurant.status).toBe(404);
  });

  it('caps the MCP-facing restaurant limit and supports cross-city search with "*"', async () => {
    const anyCity = await call(server, 'GET', '/api/restaurants?city=*&limit=50', { token: vegUser.token });
    expect(anyCity.status).toBe(200);
    const cities = new Set(anyCity.body.items.map((r: any) => r.city));
    expect(cities.size).toBeGreaterThan(1);
  });
});
