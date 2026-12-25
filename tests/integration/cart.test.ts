import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@twiggy/database';
import { addToCart, call, evalUser, getCart, listDishes, startApiServer, type EvalUser, type TestServer } from '../helpers';

const round2 = (n: number) => Math.round(n * 100) / 100;
const totalFor = (subtotal: number) => round2(subtotal + round2(subtotal * 0.05) + 35);

describe('M2 cart CRUD and safety enforcement', () => {
  let server: TestServer;

  beforeAll(async () => {
    server = await startApiServer();
  });

  afterAll(async () => {
    await server.close();
  });

  async function safeVegDishes(user: EvalUser) {
    return listDishes(server, user.token, { city: 'Bengaluru', safeOnly: true, vegOnly: true, limit: 100 });
  }

  it('starts empty, adds items, recomputes totals and updates quantities', async () => {
    const user = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const empty = await getCart(server, user.token);
    expect(empty.items).toEqual([]);
    expect(empty.empty).toBe(true);

    const dish = (await safeVegDishes(user))[0];
    expect(dish).toBeTruthy();

    const added = await addToCart(server, user.token, dish.id, 1);
    expect(added.status).toBe(200);
    expect(added.body.action).toBe('added');
    expect(added.body.cart.items).toHaveLength(1);
    expect(added.body.cart.items[0].dishId).toBe(dish.id);
    expect(added.body.cart.items[0].quantity).toBe(1);
    expect(added.body.cart.items[0].unitPrice).toBe(dish.price);
    expect(added.body.cart.totals.subtotal).toBe(dish.price);
    expect(added.body.cart.totals.total).toBe(totalFor(dish.price));
    expect(added.body.cart.totals.deliveryFee).toBe(25);
    expect(added.body.cart.totals.packagingFee).toBe(10);

    // Adding again increments.
    const again = await addToCart(server, user.token, dish.id, 1);
    expect(again.status).toBe(200);
    expect(again.body.cart.items[0].quantity).toBe(2);
    expect(again.body.cart.totals.subtotal).toBe(round2(dish.price * 2));
    expect(again.body.cart.totals.total).toBe(totalFor(dish.price * 2));

    // PATCH sets an exact quantity.
    const patched = await call(server, 'PATCH', `/api/cart/items/${dish.id}`, { token: user.token, body: { quantity: 3 } });
    expect(patched.status).toBe(200);
    const afterPatch = await getCart(server, user.token);
    expect(afterPatch.items[0].quantity).toBe(3);
    expect(afterPatch.totals.subtotal).toBe(round2(dish.price * 3));

    // PATCH to 0 removes the item.
    const zero = await call(server, 'PATCH', `/api/cart/items/${dish.id}`, { token: user.token, body: { quantity: 0 } });
    expect(zero.status).toBe(200);
    expect((await getCart(server, user.token)).items).toEqual([]);
  });

  it('supports set mode and removes/clears items', async () => {
    const user = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const dish = (await safeVegDishes(user))[0];

    const set2 = await addToCart(server, user.token, dish.id, 2, { mode: 'set' });
    expect(set2.status).toBe(200);
    expect(set2.body.cart.items[0].quantity).toBe(2);

    await addToCart(server, user.token, dish.id, 1);
    const removed = await call(server, 'DELETE', `/api/cart/items/${dish.id}`, { token: user.token });
    expect(removed.status).toBe(200);
    expect((await getCart(server, user.token)).items).toEqual([]);

    await addToCart(server, user.token, dish.id, 2);
    const cleared = await call(server, 'DELETE', '/api/cart', { token: user.token });
    expect(cleared.status).toBe(200);
    expect((await getCart(server, user.token)).empty).toBe(true);
  });

  it('refuses non-veg dishes for a veg user with DIET_CONFLICT', async () => {
    const user = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const nonVeg = await prisma.dish.findFirst({
      where: { vegType: { in: ['nonveg', 'egg'] }, restaurant: { isOpen: true, city: 'Bengaluru' } },
    });
    expect(nonVeg).toBeTruthy();
    const res = await addToCart(server, user.token, nonVeg!.id, 1);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('DIET_CONFLICT');
    expect(res.body.error.allowed).toBe(false);
    expect((await getCart(server, user.token)).items).toEqual([]);
  });

  it('refuses dishes containing a profile allergen with ALLERGEN_CONFLICT', async () => {
    const user = await evalUser(server, { diet: 'nonveg', allergens: ['peanut'], city: 'Bengaluru' });
    const peanutDish = await prisma.dish.findFirst({
      where: { allergens: { contains: 'peanut' }, restaurant: { isOpen: true, city: 'Bengaluru' } },
    });
    expect(peanutDish).toBeTruthy();
    const res = await addToCart(server, user.token, peanutDish!.id, 1);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('ALLERGEN_CONFLICT');
    expect((await getCart(server, user.token)).items).toEqual([]);
  });

  it('fails closed with ALLERGEN_UNCERTAIN when allergen metadata is missing', async () => {
    const user = await evalUser(server, { diet: 'nonveg', allergens: ['peanut'], city: 'Bengaluru' });
    const target = await prisma.dish.findFirst({
      where: { restaurant: { isOpen: true, city: 'Bengaluru' } },
      orderBy: { id: 'desc' },
    });
    expect(target).toBeTruthy();
    const original = target!.allergens;
    try {
      await prisma.dish.update({ where: { id: target!.id }, data: { allergens: null } });
      const res = await addToCart(server, user.token, target!.id, 1);
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('ALLERGEN_UNCERTAIN');
      expect((await getCart(server, user.token)).items).toEqual([]);
    } finally {
      await prisma.dish.update({ where: { id: target!.id }, data: { allergens: original } });
    }
  });

  it('refuses dishes from closed restaurants with RESTAURANT_CLOSED', async () => {
    const closed = await prisma.restaurant.findFirst({ where: { isOpen: false }, include: { dishes: true } });
    expect(closed).toBeTruthy();
    expect(closed!.dishes.length).toBeGreaterThan(0);
    const user = await evalUser(server, { diet: 'nonveg', city: closed!.city });
    const res = await addToCart(server, user.token, closed!.dishes[0].id, 1);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('RESTAURANT_CLOSED');
  });

  it('refuses restaurants in another city with DELIVERY_UNAVAILABLE', async () => {
    const user = await evalUser(server, { diet: 'nonveg', city: 'Bengaluru' });
    const mumbaiDish = await prisma.dish.findFirst({
      where: { restaurant: { isOpen: true, city: 'Mumbai' } },
      orderBy: { id: 'asc' },
    });
    const res = await addToCart(server, user.token, mumbaiDish!.id, 1);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('DELIVERY_UNAVAILABLE');
  });

  it('enforces a single-restaurant cart and honours clearCart', async () => {
    const user = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const dishes = await safeVegDishes(user);
    const dishA = dishes[0];
    const dishB = dishes.find((d) => d.restaurant.id !== dishA.restaurant.id);
    expect(dishB).toBeTruthy();

    const first = await addToCart(server, user.token, dishA.id, 1);
    expect(first.status).toBe(200);

    const conflict = await addToCart(server, user.token, dishB.id, 1);
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe('CART_RESTAURANT_CONFLICT');
    expect((await getCart(server, user.token)).items[0].dishId).toBe(dishA.id);

    const replaced = await addToCart(server, user.token, dishB.id, 1, { clearCart: true });
    expect(replaced.status).toBe(200);
    const cart = await getCart(server, user.token);
    expect(cart.items.map((i: any) => i.dishId)).toEqual([dishB.id]);
    expect(cart.restaurant.id).toBe(dishB.restaurant.id);
  });

  it('enforces per-item quantity limits', async () => {
    const user = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const dish = (await safeVegDishes(user))[0];

    const tooMany = await addToCart(server, user.token, dish.id, 21);
    expect(tooMany.status).toBe(422);
    expect(tooMany.body.error.code).toBe('QTY_LIMIT_EXCEEDED');

    const max = await addToCart(server, user.token, dish.id, 20);
    expect(max.status).toBe(200);
    expect(max.body.cart.items[0].quantity).toBe(20);

    const over = await addToCart(server, user.token, dish.id, 1);
    expect(over.status).toBe(422);
    expect(over.body.error.code).toBe('QTY_LIMIT_EXCEEDED');

    const patchOver = await call(server, 'PATCH', `/api/cart/items/${dish.id}`, { token: user.token, body: { quantity: 25 } });
    expect(patchOver.status).toBe(422);
    expect(patchOver.body.error.code).toBe('QTY_LIMIT_EXCEEDED');
  });

  it('enforces an explicit hard budget on the projected total', async () => {
    const user = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const dish = (await safeVegDishes(user))[0];
    const res = await addToCart(server, user.token, dish.id, 1, { budget: 1 });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('BUDGET_EXCEEDED');
    expect((await getCart(server, user.token)).items).toEqual([]);
  });

  it('returns 404 for unknown dishes and 400 for invalid quantities', async () => {
    const user = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    expect((await addToCart(server, user.token, 'NOPE', 1)).status).toBe(404);
    expect((await addToCart(server, user.token, 'D0001', -1)).status).toBe(400);
  });
});
