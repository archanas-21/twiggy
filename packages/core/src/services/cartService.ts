import { prisma, type PrismaClient, Prisma } from '@twiggy/database';
import { config } from '@twiggy/config';
import { formatINR } from '@twiggy/shared';
import { AppError } from '../errors';
import { haversineKm, dishEtaMinutes, combinedEtaMinutes } from '../geo';
import { computeTotals, moneyToJson, totalsToJson, dec, round2, type OrderTotalsJson } from '../money';
import { evaluateDishSafety } from '../safety/engine';
import type { SafetyErrorShape } from '@twiggy/shared';
import { loadUserContext, serializeAddress, type UserContext } from './context';
import { classifyDishCategory, spiceLabel, viewerOrigin } from './restaurantService';

type Db = PrismaClient | Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

export interface CartItemViewJson {
  dishId: string;
  restaurantId: string;
  name: string;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  spiceLabel: string;
  allergens: string[] | null;
  allergenInfoStatus: 'known' | 'unknown';
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  prepMinutes: number;
  category: string;
  available: boolean;
  etaMinutes: number;
  safety: { allowed: boolean; reasons: { code: string; message: string }[] };
}

export interface CartViewJson {
  cartId: string | null;
  empty: boolean;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    isOpen: boolean;
    openHours: string;
    rating: number;
    etaMinutes: number;
    distanceKm: number;
  } | null;
  items: CartItemViewJson[];
  itemCount: number;
  totals: OrderTotalsJson;
  etaMinutes: number | null;
  distanceKm: number | null;
  address: ReturnType<typeof serializeAddress> | null;
  profile: { diet: string; allergens: string[]; budget: number | null; city: string };
  warnings: { code: string; message: string }[];
}

const cartInclude = {
  items: {
    include: { dish: { include: { restaurant: true } } },
    orderBy: { createdAt: 'asc' as const },
  },
} satisfies Prisma.CartInclude;

type CartWithItems = Prisma.CartGetPayload<{ include: typeof cartInclude }>;

async function invalidateActiveConfirmations(db: Db, userId: string): Promise<number> {
  const res = await db.orderConfirmation.updateMany({
    where: { userId, status: 'ACTIVE' },
    data: { status: 'INVALIDATED' },
  });
  return res.count;
}

export function computeCartTotals(
  items: { price: Prisma.Decimal | number; quantity: number }[],
): ReturnType<typeof computeTotals> {
  let subtotal = dec(0);
  for (const item of items) {
    subtotal = subtotal.add(dec(item.price).mul(item.quantity));
  }
  return computeTotals(subtotal);
}

/** Build the full cart view for a user context. Always recomputes prices and safety from the DB. */
export function buildCartView(cart: CartWithItems | null, ctx: UserContext): CartViewJson {
  const origin = viewerOrigin(ctx);
  const warnings: { code: string; message: string }[] = [];

  if (!cart || cart.items.length === 0) {
    const emptyTotals = totalsToJson(computeTotals(0));
    return {
      cartId: cart?.id ?? null,
      empty: true,
      restaurant: null,
      items: [],
      itemCount: 0,
      totals: emptyTotals,
      etaMinutes: null,
      distanceKm: null,
      address: ctx.address ? serializeAddress(ctx.address) : null,
      profile: {
        diet: ctx.profile.diet,
        allergens: ctx.profile.allergens,
        budget: ctx.profile.budget,
        city: ctx.profile.city,
      },
      warnings,
    };
  }

  const first = cart.items[0];
  const restaurant = first.dish.restaurant;
  const distanceKm = haversineKm(origin, { lat: restaurant.lat, lng: restaurant.lng });
  const items: CartItemViewJson[] = cart.items.map((item) => {
    const d = item.dish;
    const safety = evaluateDishSafety(ctx.subject, {
      id: d.id,
      name: d.name,
      restaurantId: restaurant.id,
      restaurantName: restaurant.name,
      vegType: d.vegType,
      jainFriendly: d.jainFriendly,
      available: d.available,
      allergensRaw: d.allergens,
      crossContaminationRaw: d.crossContamination,
      restaurantOpen: restaurant.isOpen,
    });
    if (!safety.allowed) {
      for (const r of safety.reasons) warnings.push({ code: r.code, message: r.message });
    }
    const unitPrice = d.price;
    return {
      dishId: d.id,
      restaurantId: d.restaurantId,
      name: d.name,
      vegType: d.vegType,
      jainFriendly: d.jainFriendly,
      spiceLevel: d.spiceLevel,
      spiceLabel: spiceLabel(d.spiceLevel),
      allergens: safety.allergenMeta.status === 'known' ? safety.allergenMeta.allergens : null,
      allergenInfoStatus: safety.allergenMeta.status,
      quantity: item.quantity,
      unitPrice: moneyToJson(unitPrice),
      lineTotal: moneyToJson(round2(dec(unitPrice).mul(item.quantity))),
      prepMinutes: d.prepMinutes,
      category: classifyDishCategory(d.name, restaurant.cuisine),
      available: d.available,
      etaMinutes: dishEtaMinutes(d.prepMinutes, distanceKm),
      safety: {
        allowed: safety.allowed,
        reasons: safety.reasons.map((r) => ({ code: r.code, message: r.message })),
      },
    };
  });

  const totals = computeCartTotals(
    cart.items.map((i) => ({ price: i.dish.price, quantity: i.quantity })),
  );
  const totalsJson = totalsToJson(totals);
  const etaMinutes = combinedEtaMinutes(
    cart.items.map((i) => i.dish.prepMinutes),
    distanceKm,
  );

  if (!restaurant.isOpen) {
    warnings.push({ code: 'RESTAURANT_CLOSED', message: `${restaurant.name} is currently closed and cannot accept orders.` });
  }
  if (ctx.address) {
    if (ctx.address.city.toLowerCase() !== restaurant.city.toLowerCase()) {
      warnings.push({
        code: 'DELIVERY_UNAVAILABLE',
        message: `${restaurant.name} is in ${restaurant.city}, which doesn't deliver to your address in ${ctx.address.city}.`,
      });
    }
  } else {
    warnings.push({ code: 'ADDRESS_REQUIRED', message: 'Add a delivery address before checkout.' });
  }
  if (ctx.profile.budget !== null && totalsJson.total > ctx.profile.budget) {
    warnings.push({
      code: 'BUDGET_SOFT_WARNING',
      message: `Your order total (${formatINR(totalsJson.total)}) is above your default budget of ${formatINR(ctx.profile.budget)}.`,
    });
  }

  return {
    cartId: cart.id,
    empty: false,
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      isOpen: restaurant.isOpen,
      openHours: restaurant.openHours,
      rating: restaurant.rating,
      etaMinutes,
      distanceKm,
    },
    items,
    itemCount: cart.items.reduce((s, i) => s + i.quantity, 0),
    totals: totalsJson,
    etaMinutes,
    distanceKm,
    address: ctx.address ? serializeAddress(ctx.address) : null,
    profile: {
      diet: ctx.profile.diet,
      allergens: ctx.profile.allergens,
      budget: ctx.profile.budget,
      city: ctx.profile.city,
    },
    warnings,
  };
}

export async function getCart(userId: string): Promise<CartViewJson> {
  const ctx = await loadUserContext(userId);
  const cart = await prisma.cart.findUnique({ where: { userId }, include: cartInclude });
  return buildCartView(cart, ctx);
}

export interface AddToCartInput {
  dishId: string;
  quantity?: number;
  /** 'add' increments the quantity (default); 'set' replaces it with the exact amount. */
  mode?: 'add' | 'set';
  /** Clear any items from another restaurant before adding. */
  clearCart?: boolean;
  /** Optional hard budget for the whole order total (explicit user budget). */
  budget?: number;
}

export interface CartMutationResult {
  action: 'added' | 'updated' | 'removed' | 'noop';
  message: string;
  cart: CartViewJson;
}

/**
 * Add / update / remove a dish in the user's cart.
 * Enforces the full safety checklist (diet, allergens, availability, restaurant open,
 * delivery coverage, quantity limits, optional hard budget) inside a DB transaction, and
 * invalidates any outstanding order confirmation because the cart changed.
 */
export async function addToCart(userId: string, input: AddToCartInput): Promise<CartMutationResult> {
  const quantity = input.quantity ?? 1;
  const mode = input.mode ?? 'add';
  if (!Number.isInteger(quantity) || quantity < 0) {
    throw new AppError('VALIDATION_ERROR', 'quantity must be a non-negative integer.', 400);
  }

  const ctx = await loadUserContext(userId);
  const dish = await prisma.dish.findUnique({ where: { id: input.dishId }, include: { restaurant: true } });
  if (!dish) throw new AppError('NOT_FOUND', `Dish "${input.dishId}" was not found.`, 404);
  const restaurant = dish.restaurant;

  // ── Safety engine (backend-enforced, never overridable by the caller/LLM) ──
  const safety = evaluateDishSafety(ctx.subject, {
    id: dish.id,
    name: dish.name,
    restaurantId: restaurant.id,
    restaurantName: restaurant.name,
    vegType: dish.vegType,
    jainFriendly: dish.jainFriendly,
    available: dish.available,
    allergensRaw: dish.allergens,
    crossContaminationRaw: dish.crossContamination,
    restaurantOpen: restaurant.isOpen,
  });
  if (!safety.allowed) {
    const first = safety.reasons[0];
    throw new AppError(first.code, safety.reasons.map((r) => r.message).join(' '), 422, {
      reasons: safety.reasons.map((r: SafetyErrorShape) => ({ code: r.code, message: r.message })),
      dishId: dish.id,
      dishName: dish.name,
    });
  }

  // ── Removal / no-op path (quantity 0 or set to 0) ─────────────────────────
  if (quantity === 0) {
    const existing = await prisma.cartItem.findFirst({ where: { cart: { userId }, dishId: dish.id } });
    if (!existing) {
      const view = await getCart(userId);
      return { action: 'noop', message: `"${dish.name}" is not in your cart.`, cart: view };
    }
    const cart = await prisma.$transaction(async (tx) => {
      await tx.cartItem.delete({ where: { id: existing.id } });
      const remaining = await tx.cartItem.count({ where: { cartId: existing.cartId } });
      if (remaining === 0) await tx.cart.update({ where: { id: existing.cartId }, data: { restaurantId: null } });
      await invalidateActiveConfirmations(tx, userId);
      return tx.cart.findUnique({ where: { userId }, include: cartInclude });
    });
    return { action: 'removed', message: `Removed "${dish.name}" from your cart.`, cart: buildCartView(cart, ctx) };
  }

  // ── Delivery coverage check ───────────────────────────────────────────────
  if (!ctx.address) {
    throw new AppError('VALIDATION_ERROR', 'Add a delivery address before adding items to your cart.', 422);
  }
  const distanceKm = haversineKm({ lat: ctx.address.lat, lng: ctx.address.lng }, { lat: restaurant.lat, lng: restaurant.lng });
  if (
    ctx.address.city.trim().toLowerCase() !== restaurant.city.trim().toLowerCase() ||
    distanceKm > config.maxDeliveryRadiusKm
  ) {
    throw new AppError(
      'DELIVERY_UNAVAILABLE',
      `${restaurant.name} (${restaurant.city}) does not deliver to your address in ${ctx.address.city}${distanceKm > config.maxDeliveryRadiusKm ? ` (${distanceKm} km away, max ${config.maxDeliveryRadiusKm} km)` : ''}.`,
      422,
      { restaurantCity: restaurant.city, addressCity: ctx.address.city, distanceKm, maxRadiusKm: config.maxDeliveryRadiusKm },
    );
  }

  let finalQty = 0;
  let action: CartMutationResult['action'] = 'added';

  const updatedCart = await prisma.$transaction(async (tx) => {
    let cart = await tx.cart.findUnique({ where: { userId }, include: { items: { include: { dish: true } } } });
    if (!cart) {
      cart = await tx.cart.create({ data: { userId }, include: { items: { include: { dish: true } } } });
    }

    const existingSame = cart.items.find((i) => i.dishId === dish.id);
    const otherItems = cart.items.filter((i) => i.dish.restaurantId !== dish.restaurantId);
    if (otherItems.length > 0) {
      if (!input.clearCart) {
        const otherRestaurantId = otherItems[0].dish.restaurantId;
        const otherRestaurant = await tx.restaurant.findUnique({ where: { id: otherRestaurantId }, select: { name: true } });
        throw new AppError(
          'CART_RESTAURANT_CONFLICT',
          `Your cart already has items from ${otherRestaurant?.name ?? 'another restaurant'}. Adding "${dish.name}" from ${restaurant.name} would replace them — call add_to_cart with clear_cart=true to start a new cart, or keep your current cart.`,
          409,
          {
            currentRestaurantId: otherRestaurantId,
            currentRestaurantName: otherRestaurant?.name ?? null,
            newRestaurantId: restaurant.id,
            newRestaurantName: restaurant.name,
            hint: 'Pass clear_cart: true to replace the current cart.',
          },
        );
      }
    }

    const existingQty = existingSame?.quantity ?? 0;
    finalQty = mode === 'set' ? quantity : existingQty + quantity;
    if (finalQty > config.maxQtyPerItem) {
      throw new AppError(
        'QTY_LIMIT_EXCEEDED',
        `You can order at most ${config.maxQtyPerItem} units of "${dish.name}" per order.`,
        422,
        { maxQtyPerItem: config.maxQtyPerItem, requested: finalQty },
      );
    }
    action = existingSame ? (mode === 'add' ? 'updated' : 'updated') : 'added';

    // Project the cart after this change for the optional hard budget check.
    const projected: { price: Prisma.Decimal | number; quantity: number }[] = [];
    if (input.clearCart) {
      // only the new dish remains (handled below)
    }
    for (const item of cart.items) {
      if (input.clearCart && item.dish.restaurantId !== dish.restaurantId) continue;
      if (item.dishId === dish.id) continue;
      projected.push({ price: item.dish.price, quantity: item.quantity });
    }
    projected.push({ price: dish.price, quantity: finalQty });
    const totals = computeCartTotals(projected);
    if (input.budget !== undefined && totals.total.gt(dec(input.budget))) {
      throw new AppError(
        'BUDGET_EXCEEDED',
        `This would bring your order total to ${formatINR(moneyToJson(totals.total))}, which exceeds your budget of ${formatINR(input.budget)}.`,
        422,
        { total: moneyToJson(totals.total), subtotal: moneyToJson(totals.subtotal), budget: input.budget },
      );
    }

    if (input.clearCart) {
      await tx.cartItem.deleteMany({ where: { cartId: cart.id, NOT: { dishId: dish.id } } });
    }
    if (existingSame) {
      await tx.cartItem.update({
        where: { id: existingSame.id },
        data: { quantity: finalQty, unitPrice: dish.price },
      });
    } else {
      await tx.cartItem.create({
        data: { cartId: cart.id, dishId: dish.id, quantity: finalQty, unitPrice: dish.price },
      });
    }
    await tx.cart.update({ where: { id: cart.id }, data: { restaurantId: restaurant.id } });
    await invalidateActiveConfirmations(tx, userId);
    return tx.cart.findUnique({ where: { userId }, include: cartInclude });
  });

  const view = buildCartView(updatedCart, ctx);
  const restaurantLines = view.items.reduce((s, i) => s + i.quantity, 0);
  const message =
    action === 'added'
      ? `Added ${quantity} × "${dish.name}" from ${restaurant.name}.`
      : `Updated "${dish.name}" to ${finalQty} × in your cart.`;
  return { action, message: `${message} Cart now has ${restaurantLines} item${restaurantLines === 1 ? '' : 's'}.`, cart: view };
}

/** Set the exact quantity of a dish in the cart (0 removes it). */
export async function updateCartItem(userId: string, dishId: string, quantity: number): Promise<CartMutationResult> {
  return addToCart(userId, { dishId, quantity, mode: 'set' });
}

export async function removeCartItem(userId: string, dishId: string): Promise<CartMutationResult> {
  return addToCart(userId, { dishId, quantity: 0 });
}

export async function clearCart(userId: string): Promise<{ cart: CartViewJson; message: string }> {
  const ctx = await loadUserContext(userId);
  const cart = await prisma.$transaction(async (tx) => {
    const existing = await tx.cart.findUnique({ where: { userId } });
    if (existing) {
      await tx.cartItem.deleteMany({ where: { cartId: existing.id } });
      await tx.cart.update({ where: { id: existing.id }, data: { restaurantId: null } });
    }
    await invalidateActiveConfirmations(tx, userId);
    return tx.cart.findUnique({ where: { userId }, include: cartInclude });
  });
  return { cart: buildCartView(cart, ctx), message: 'Cart cleared.' };
}
