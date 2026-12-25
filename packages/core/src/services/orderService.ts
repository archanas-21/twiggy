import { createHash, randomBytes, randomInt } from 'node:crypto';
import { prisma, Prisma } from '@twiggy/database';
import { config } from '@twiggy/config';
import {
  ACTIVE_ORDER_STATUSES,
  CANCELLABLE_ORDER_STATUSES,
  formatINR,
  ORDER_STATUS_LABELS,
  type OrderStatus,
  type SafetyErrorShape,
} from '@twiggy/shared';
import { AppError } from '../errors';
import { events } from '../events';
import { combinedEtaMinutes, haversineKm } from '../geo';
import { computeTotals, dec, moneyToJson, round2, totalsToJson, type OrderTotalsJson } from '../money';
import { evaluateDishSafety } from '../safety/engine';
import { loadUserContext, serializeAddress, type AddressRecord, type UserContext } from './context';
import { refreshMemory } from './memoryService';

const cartInclude = {
  items: {
    include: { dish: { include: { restaurant: true } } },
    orderBy: { createdAt: 'asc' as const },
  },
} satisfies Prisma.CartInclude;

const orderInclude = {
  items: { orderBy: { name: 'asc' as const } },
  history: { orderBy: { createdAt: 'asc' as const } },
  restaurant: { select: { id: true, name: true, city: true, cuisine: true, openHours: true, rating: true } },
} satisfies Prisma.OrderInclude;

type OrderWithDetails = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

// ──────────────────────────────────────────────────────────────
// Confirmation-ID primitives
// ──────────────────────────────────────────────────────────────

export function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

export function computeAddressHash(a: Pick<AddressRecord, 'label' | 'line1' | 'area' | 'city' | 'lat' | 'lng'>): string {
  return sha256Hex(JSON.stringify([a.label, a.line1, a.area, a.city, a.lat, a.lng]));
}

export interface FingerprintInput {
  userId: string;
  restaurantId: string;
  addressId: string;
  addressHash: string;
  items: { dishId: string; unitPrice: Prisma.Decimal | number | string; quantity: number }[];
  subtotal: Prisma.Decimal;
  total: Prisma.Decimal;
}

/** Binds a confirmation ID to the exact user, cart contents, prices, total and delivery address. */
export function computeCartFingerprint(input: FingerprintInput): string {
  const items = [...input.items]
    .sort((a, b) => a.dishId.localeCompare(b.dishId))
    .map((i) => `${i.dishId}:${i.quantity}:${dec(i.unitPrice).toFixed(2)}`);
  return sha256Hex(
    JSON.stringify({
      u: input.userId,
      r: input.restaurantId,
      a: input.addressId,
      ah: input.addressHash,
      items,
      s: dec(input.subtotal).toFixed(2),
      t: dec(input.total).toFixed(2),
    }),
  );
}

/** Cryptographically unpredictable, URL-safe confirmation token (256 bits of entropy). */
export function generateConfirmationToken(): string {
  return randomBytes(32).toString('base64url');
}

// ──────────────────────────────────────────────────────────────
// Shared checkout state loader (used by preview and place)
// ──────────────────────────────────────────────────────────────

interface CheckoutState {
  ctx: UserContext;
  cart: Prisma.CartGetPayload<{ include: typeof cartInclude }>;
  restaurant: { id: string; name: string; city: string; cuisine: string; isOpen: boolean; openHours: string; rating: number; lat: number; lng: number };
  address: AddressRecord;
  distanceKm: number;
  etaMinutes: number;
  totals: ReturnType<typeof computeTotals>;
  fingerprint: string;
  addressHash: string;
  itemsCount: number;
}

async function loadCheckoutState(userId: string, addressId?: string): Promise<CheckoutState> {
  const ctx = await loadUserContext(userId);

  let address: AddressRecord | null = null;
  if (addressId) {
    address = ctx.addresses.find((a) => a.id === addressId) ?? null;
    if (!address) throw new AppError('NOT_FOUND', 'Delivery address not found for this account.', 404);
  } else {
    address = ctx.address;
  }
  if (!address) {
    throw new AppError('VALIDATION_ERROR', 'Add a delivery address before checking out.', 422);
  }

  const cart = await prisma.cart.findUnique({ where: { userId }, include: cartInclude });
  if (!cart || cart.items.length === 0) {
    throw new AppError('CART_EMPTY', 'Your cart is empty. Add dishes before previewing an order.', 422);
  }

  const restaurant = cart.items[0].dish.restaurant;
  if (!restaurant.isOpen) {
    throw new AppError('RESTAURANT_CLOSED', `${restaurant.name} is currently closed and cannot accept orders.`, 409, {
      restaurantId: restaurant.id,
    });
  }

  const distanceKm = haversineKm({ lat: address.lat, lng: address.lng }, { lat: restaurant.lat, lng: restaurant.lng });
  if (
    address.city.trim().toLowerCase() !== restaurant.city.trim().toLowerCase() ||
    distanceKm > config.maxDeliveryRadiusKm
  ) {
    throw new AppError(
      'DELIVERY_UNAVAILABLE',
      `${restaurant.name} (${restaurant.city}) does not deliver to your address in ${address.city}.`,
      422,
      { restaurantCity: restaurant.city, addressCity: address.city, distanceKm, maxRadiusKm: config.maxDeliveryRadiusKm },
    );
  }

  // Re-run the full safety policy on every cart line (prices, diet, allergens, availability).
  const allReasons: SafetyErrorShape[] = [];
  for (const item of cart.items) {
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
    if (!safety.allowed) allReasons.push(...safety.reasons);
  }
  if (allReasons.length > 0) {
    const first = allReasons[0];
    throw new AppError(first.code, allReasons.map((r) => r.message).join(' '), 422, {
      reasons: allReasons.map((r) => ({ code: r.code, message: r.message })),
    });
  }

  let subtotal = dec(0);
  for (const item of cart.items) subtotal = subtotal.add(dec(item.dish.price).mul(item.quantity));
  const totals = computeTotals(subtotal);
  const etaMinutes = combinedEtaMinutes(
    cart.items.map((i) => i.dish.prepMinutes),
    distanceKm,
  );
  const addressHash = computeAddressHash(address);
  const fingerprint = computeCartFingerprint({
    userId,
    restaurantId: restaurant.id,
    addressId: address.id,
    addressHash,
    items: cart.items.map((i) => ({ dishId: i.dishId, unitPrice: i.dish.price, quantity: i.quantity })),
    subtotal: totals.subtotal,
    total: totals.total,
  });

  return {
    ctx,
    cart,
    restaurant,
    address,
    distanceKm,
    etaMinutes,
    totals,
    fingerprint,
    addressHash,
    itemsCount: cart.items.reduce((s, i) => s + i.quantity, 0),
  };
}

function previewItems(state: CheckoutState) {
  return state.cart.items.map((item) => {
    const d = item.dish;
    const lineTotal = round2(dec(d.price).mul(item.quantity));
    return {
      dishId: d.id,
      name: d.name,
      vegType: d.vegType,
      jainFriendly: d.jainFriendly,
      spiceLevel: d.spiceLevel,
      allergens: d.allergens,
      quantity: item.quantity,
      unitPrice: moneyToJson(dec(d.price)),
      lineTotal: moneyToJson(lineTotal),
      prepMinutes: d.prepMinutes,
    };
  });
}

// ──────────────────────────────────────────────────────────────
// preview_order
// ──────────────────────────────────────────────────────────────

export interface PreviewOrderInput {
  addressId?: string;
  budget?: number;
  highValueConfirmation?: boolean;
}

export interface PreviewOrderResult {
  requires_extra_confirmation: boolean;
  high_value: boolean;
  high_value_threshold: number;
  confirmation_id?: string;
  expires_at?: string;
  expires_in_seconds?: number;
  single_use: true;
  restaurant: { id: string; name: string; city: string; cuisine: string; isOpen: boolean };
  items: ReturnType<typeof previewItems>;
  item_count: number;
  totals: OrderTotalsJson;
  eta_minutes: number;
  distance_km: number;
  address: ReturnType<typeof serializeAddress>;
  budget: { requested: number | null; profile_default: number | null; within_budget: boolean | null };
  user_constraints: { diet: string; allergens: string[] };
  message: string;
}

export async function previewOrder(userId: string, input: PreviewOrderInput = {}): Promise<PreviewOrderResult> {
  const state = await loadCheckoutState(userId, input.addressId);
  const { totals, ctx } = state;
  const totalNum = moneyToJson(totals.total);

  if (input.budget !== undefined && totals.total.gt(dec(input.budget))) {
    throw new AppError(
      'BUDGET_EXCEEDED',
      `Order total ${formatINR(totalNum)} exceeds your budget of ${formatINR(input.budget)}. Remove some items or ask the user to raise the budget before placing the order.`,
      422,
      { total: totalNum, subtotal: moneyToJson(totals.subtotal), budget: input.budget },
    );
  }

  const highValue = totals.total.gt(dec(config.highValueThreshold));
  const base = {
    high_value: highValue,
    high_value_threshold: config.highValueThreshold,
    single_use: true as const,
    restaurant: {
      id: state.restaurant.id,
      name: state.restaurant.name,
      city: state.restaurant.city,
      cuisine: state.restaurant.cuisine,
      isOpen: state.restaurant.isOpen,
    },
    items: previewItems(state),
    item_count: state.itemsCount,
    totals: totalsToJson(totals),
    eta_minutes: state.etaMinutes,
    distance_km: state.distanceKm,
    address: serializeAddress(state.address),
    budget: {
      requested: input.budget ?? null,
      profile_default: ctx.profile.budget,
      within_budget: input.budget !== undefined ? totals.total.lte(dec(input.budget)) : null,
    },
    user_constraints: { diet: ctx.profile.diet, allergens: ctx.profile.allergens },
  };

  // Any older confirmation is stale the moment a new preview is requested.
  await prisma.orderConfirmation.updateMany({
    where: { userId, status: 'ACTIVE' },
    data: { status: 'INVALIDATED' },
  });

  if (highValue && !input.highValueConfirmation) {
    return {
      ...base,
      requires_extra_confirmation: true,
      message: `Order total ${formatINR(totalNum)} is above ${formatINR(config.highValueThreshold)}, so an extra explicit confirmation from the user is required. Ask the user to confirm this exact total; only after they explicitly agree, call preview_order again with high_value_confirmation=true.`,
    };
  }

  const token = generateConfirmationToken();
  const tokenHash = sha256Hex(token);
  const expiresAt = new Date(Date.now() + config.confirmationTtlSeconds * 1000);

  await prisma.$transaction(async (tx) => {
    // Keep the cart's price snapshots in sync with the authoritative dish prices.
    for (const item of state.cart.items) {
      if (!dec(item.unitPrice).eq(dec(item.dish.price))) {
        await tx.cartItem.update({ where: { id: item.id }, data: { unitPrice: item.dish.price } });
      }
    }
    await tx.orderConfirmation.create({
      data: {
        tokenHash,
        userId,
        restaurantId: state.restaurant.id,
        cartFingerprint: state.fingerprint,
        addressId: state.address.id,
        addressHash: state.addressHash,
        subtotal: totals.subtotal,
        total: totals.total,
        itemsCount: state.itemsCount,
        highValueAcknowledged: highValue,
        status: 'ACTIVE',
        expiresAt,
      },
    });
  });

  return {
    ...base,
    requires_extra_confirmation: false,
    confirmation_id: token,
    expires_at: expiresAt.toISOString(),
    expires_in_seconds: config.confirmationTtlSeconds,
    message: `Order preview ready: ${state.itemsCount} item(s) from ${state.restaurant.name}, total ${formatINR(totalNum)}, ETA ${state.etaMinutes} min. Confirmation ID issued — valid for ${Math.round(config.confirmationTtlSeconds / 60)} minutes, single-use, bound to this account, cart, total and delivery address.`,
  };
}

// ──────────────────────────────────────────────────────────────
// place_order
// ──────────────────────────────────────────────────────────────

const ORDER_NUMBER_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateOrderNumber(): string {
  let out = '';
  for (let i = 0; i < 6; i++) out += ORDER_NUMBER_ALPHABET[randomInt(0, ORDER_NUMBER_ALPHABET.length)];
  return `TWG-${out}`;
}

export async function placeOrder(userId: string, input: { confirmationId: string }) {
  const confirmationId = typeof input?.confirmationId === 'string' ? input.confirmationId.trim() : '';
  if (!confirmationId) {
    throw new AppError('CONFIRMATION_INVALID', 'A confirmation_id from preview_order is required to place an order.', 400);
  }
  const tokenHash = sha256Hex(confirmationId);
  const conf = await prisma.orderConfirmation.findUnique({ where: { tokenHash } });
  if (!conf || conf.userId !== userId) {
    throw new AppError('CONFIRMATION_INVALID', 'Invalid confirmation ID. Call preview_order to get a valid confirmation.', 400);
  }
  if (conf.status === 'USED' || conf.usedAt) {
    throw new AppError('CONFIRMATION_USED', 'This confirmation ID has already been used. Request a new preview to place another order.', 409);
  }
  if (conf.status === 'INVALIDATED') {
    throw new AppError('CONFIRMATION_INVALIDATED', 'This confirmation was invalidated because the cart or preview changed. Request a new preview.', 409);
  }
  if (conf.expiresAt.getTime() <= Date.now()) {
    throw new AppError('CONFIRMATION_EXPIRED', 'This confirmation ID has expired. Request a new preview.', 410);
  }

  // Re-validate everything against the live cart immediately before order creation.
  const state = await loadCheckoutState(userId, conf.addressId);
  if (
    state.restaurant.id !== conf.restaurantId ||
    state.fingerprint !== conf.cartFingerprint ||
    state.addressHash !== conf.addressHash ||
    !state.totals.total.eq(conf.total) ||
    !state.totals.subtotal.eq(conf.subtotal)
  ) {
    throw new AppError(
      'CONFIRMATION_MISMATCH',
      'The cart, total or delivery address has changed since the preview was created. Request a new preview.',
      409,
    );
  }
  if (state.totals.total.gt(dec(config.highValueThreshold)) && !conf.highValueAcknowledged) {
    throw new AppError(
      'HIGH_VALUE_CONFIRMATION_REQUIRED',
      `Order total ${formatINR(moneyToJson(state.totals.total))} is above ${formatINR(config.highValueThreshold)} and needs an additional explicit confirmation. Call preview_order with high_value_confirmation=true first.`,
      422,
    );
  }

  const now = new Date();
  const estimatedDeliveryAt = new Date(now.getTime() + state.etaMinutes * 60_000);

  const order = await prisma.$transaction(async (tx) => {
    // Atomic single-use claim: protects against concurrent duplicate submissions.
    const claimed = await tx.orderConfirmation.updateMany({
      where: { id: conf.id, status: 'ACTIVE', usedAt: null },
      data: { status: 'USED', usedAt: now },
    });
    if (claimed.count !== 1) {
      throw new AppError('CONFIRMATION_USED', 'This confirmation ID was already used by another request.', 409);
    }

    let orderNumber = generateOrderNumber();
    for (let attempt = 0; attempt < 5; attempt++) {
      const clash = await tx.order.findUnique({ where: { orderNumber }, select: { id: true } });
      if (!clash) break;
      orderNumber = generateOrderNumber();
    }

    const created = await tx.order.create({
      data: {
        orderNumber,
        userId,
        restaurantId: state.restaurant.id,
        restaurantName: state.restaurant.name,
        restaurantCity: state.restaurant.city,
        status: 'PLACED',
        subtotal: state.totals.subtotal,
        deliveryFee: state.totals.deliveryFee,
        packagingFee: state.totals.packagingFee,
        tax: state.totals.tax,
        total: state.totals.total,
        etaMinutes: state.etaMinutes,
        distanceKm: state.distanceKm,
        addressLabel: state.address.label,
        addressLine: `${state.address.line1}, ${state.address.area}`,
        addressCity: state.address.city,
        addressLat: state.address.lat,
        addressLng: state.address.lng,
        placedAt: now,
        estimatedDeliveryAt,
        items: {
          create: state.cart.items.map((item) => ({
            dishId: item.dishId,
            name: item.dish.name,
            vegType: item.dish.vegType,
            jainFriendly: item.dish.jainFriendly,
            allergens: item.dish.allergens,
            spiceLevel: item.dish.spiceLevel,
            unitPrice: item.dish.price,
            quantity: item.quantity,
            lineTotal: round2(dec(item.dish.price).mul(item.quantity)),
          })),
        },
        history: {
          create: { status: 'PLACED', note: 'Order placed', createdAt: now },
        },
      },
      include: orderInclude,
    });

    await tx.orderConfirmation.update({ where: { id: conf.id }, data: { orderId: created.id } });
    await tx.cartItem.deleteMany({ where: { cartId: state.cart.id } });
    await tx.cart.update({ where: { id: state.cart.id }, data: { restaurantId: null } });

    return created;
  });

  // Preference memory is derived from order history only (and is user-deletable).
  await refreshMemory(userId).catch(() => undefined);

  events.emitOrderStatus({
    orderId: order.id,
    orderNumber: order.orderNumber,
    userId,
    status: 'PLACED',
    previousStatus: null,
    at: now.toISOString(),
  });

  return {
    order: buildOrderView(order),
    message: `Order ${order.orderNumber} placed successfully at ${order.restaurantName}. Estimated delivery in ${order.etaMinutes} minutes.`,
  };
}

// ──────────────────────────────────────────────────────────────
// Order views, tracking, history, cancellation
// ──────────────────────────────────────────────────────────────

export interface OrderViewJson {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  statusLabel: string;
  placedAt: string;
  acceptedAt: string | null;
  preparingAt: string | null;
  outForDeliveryAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  estimatedDeliveryAt: string;
  etaMinutes: number;
  remainingMinutes: number | null;
  restaurant: { id: string; name: string; city: string; cuisine: string; openHours: string; rating: number };
  items: {
    dishId: string;
    name: string;
    vegType: string;
    jainFriendly: boolean;
    allergens: string | null;
    spiceLevel: number;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }[];
  itemCount: number;
  totals: OrderTotalsJson;
  address: { label: string; line: string; city: string; lat: number; lng: number };
  timeline: { status: string; label: string; at: string | null; done: boolean; current: boolean }[];
  canCancel: boolean;
  canReorder: boolean;
  isActive: boolean;
}

const TIMELINE_FLOW: OrderStatus[] = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];

export function buildOrderView(order: OrderWithDetails, now: Date = new Date()): OrderViewJson {
  const status = order.status as OrderStatus;
  const historyByStatus = new Map<string, Date>();
  for (const h of order.history) {
    if (!historyByStatus.has(h.status)) historyByStatus.set(h.status, h.createdAt);
  }
  const timestampFor = (s: OrderStatus): string | null => {
    const map: Record<string, Date | null | undefined> = {
      PLACED: order.placedAt,
      ACCEPTED: order.acceptedAt ?? historyByStatus.get('ACCEPTED'),
      PREPARING: order.preparingAt ?? historyByStatus.get('PREPARING'),
      OUT_FOR_DELIVERY: order.outForDeliveryAt ?? historyByStatus.get('OUT_FOR_DELIVERY'),
      DELIVERED: order.deliveredAt ?? historyByStatus.get('DELIVERED'),
      CANCELLED: order.cancelledAt ?? historyByStatus.get('CANCELLED'),
    };
    const d = map[s];
    return d ? d.toISOString() : null;
  };

  let timeline: OrderViewJson['timeline'];
  if (status === 'CANCELLED') {
    timeline = [
      { status: 'PLACED', label: ORDER_STATUS_LABELS.PLACED, at: timestampFor('PLACED'), done: true, current: false },
      { status: 'CANCELLED', label: ORDER_STATUS_LABELS.CANCELLED, at: timestampFor('CANCELLED'), done: true, current: true },
    ];
  } else {
    const currentIdx = TIMELINE_FLOW.indexOf(status);
    timeline = TIMELINE_FLOW.map((s, idx) => ({
      status: s,
      label: ORDER_STATUS_LABELS[s],
      at: idx <= currentIdx ? timestampFor(s) : null,
      done: idx < currentIdx || (idx === currentIdx && s === 'DELIVERED'),
      current: s === status,
    }));
  }

  const isActive = (ACTIVE_ORDER_STATUSES as string[]).includes(status);
  let remainingMinutes: number | null = null;
  if (status === 'DELIVERED') remainingMinutes = 0;
  else if (isActive) {
    remainingMinutes = Math.max(0, Math.ceil((order.estimatedDeliveryAt.getTime() - now.getTime()) / 60_000));
  }

  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status,
    statusLabel: ORDER_STATUS_LABELS[status] ?? status,
    placedAt: order.placedAt.toISOString(),
    acceptedAt: timestampFor('ACCEPTED'),
    preparingAt: timestampFor('PREPARING'),
    outForDeliveryAt: timestampFor('OUT_FOR_DELIVERY'),
    deliveredAt: timestampFor('DELIVERED'),
    cancelledAt: timestampFor('CANCELLED'),
    cancelReason: order.cancelReason,
    estimatedDeliveryAt: order.estimatedDeliveryAt.toISOString(),
    etaMinutes: order.etaMinutes,
    remainingMinutes,
    restaurant: {
      id: order.restaurant.id,
      name: order.restaurant.name,
      city: order.restaurant.city,
      cuisine: order.restaurant.cuisine,
      openHours: order.restaurant.openHours,
      rating: order.restaurant.rating,
    },
    items: order.items.map((i) => ({
      dishId: i.dishId,
      name: i.name,
      vegType: i.vegType,
      jainFriendly: i.jainFriendly,
      allergens: i.allergens,
      spiceLevel: i.spiceLevel,
      quantity: i.quantity,
      unitPrice: moneyToJson(dec(i.unitPrice)),
      lineTotal: moneyToJson(dec(i.lineTotal)),
    })),
    itemCount: order.items.reduce((s, i) => s + i.quantity, 0),
    totals: totalsToJson({
      subtotal: dec(order.subtotal),
      deliveryFee: dec(order.deliveryFee),
      packagingFee: dec(order.packagingFee),
      tax: dec(order.tax),
      total: dec(order.total),
    }),
    address: {
      label: order.addressLabel,
      line: order.addressLine,
      city: order.addressCity,
      lat: order.addressLat,
      lng: order.addressLng,
    },
    timeline,
    canCancel: (CANCELLABLE_ORDER_STATUSES as string[]).includes(status),
    canReorder: status === 'DELIVERED' || status === 'CANCELLED',
    isActive,
  };
}

async function findUserOrder(userId: string, orderRef: string) {
  return prisma.order.findFirst({
    where: { userId, OR: [{ id: orderRef }, { orderNumber: orderRef.toUpperCase() }] },
    include: orderInclude,
  });
}

export async function getOrder(userId: string, orderRef: string) {
  const order = await findUserOrder(userId, orderRef);
  if (!order) throw new AppError('NOT_FOUND', 'Order not found.', 404);
  return buildOrderView(order);
}

const STATUS_PHRASE: Record<string, string> = {
  PLACED: 'placed and waiting for the restaurant to accept it',
  ACCEPTED: 'accepted by the restaurant',
  PREPARING: 'being prepared in the kitchen',
  OUT_FOR_DELIVERY: 'out for delivery',
  DELIVERED: 'delivered',
  CANCELLED: 'cancelled',
};

export async function trackOrder(userId: string, orderRef?: string) {
  if (orderRef) {
    const order = await findUserOrder(userId, orderRef);
    if (!order) throw new AppError('NOT_FOUND', `Order "${orderRef}" was not found for this account.`, 404);
    const view = buildOrderView(order);
    const phrase = STATUS_PHRASE[view.status] ?? view.statusLabel.toLowerCase();
    return {
      found: true,
      active: view.isActive,
      note: view.isActive
        ? `Order ${view.orderNumber} is ${phrase}. Estimated delivery in ${view.remainingMinutes} min.`
        : `Order ${view.orderNumber} is ${phrase}.`,
      order: view,
    };
  }

  const active = await prisma.order.findFirst({
    where: { userId, status: { in: [...ACTIVE_ORDER_STATUSES] } },
    orderBy: { placedAt: 'desc' },
    include: orderInclude,
  });
  if (active) {
    const view = buildOrderView(active);
    const phrase = STATUS_PHRASE[view.status] ?? view.statusLabel.toLowerCase();
    return {
      found: true,
      active: true,
      note: `Order ${view.orderNumber} is ${phrase}. Estimated delivery in ${view.remainingMinutes} min.`,
      order: view,
    };
  }
  const latest = await prisma.order.findFirst({
    where: { userId },
    orderBy: { placedAt: 'desc' },
    include: orderInclude,
  });
  if (!latest) {
    throw new AppError('NOT_FOUND', 'You have no orders yet.', 404);
  }
  const view = buildOrderView(latest);
  const phrase = STATUS_PHRASE[view.status] ?? view.statusLabel.toLowerCase();
  return {
    found: true,
    active: false,
    note: `No active order right now. Your latest order ${view.orderNumber} (${view.restaurant.name}) is ${phrase}.`,
    order: view,
  };
}

export async function listOrders(userId: string, filter: 'all' | 'active' | 'past' = 'all') {
  const orders = await prisma.order.findMany({
    where: { userId },
    orderBy: { placedAt: 'desc' },
    include: orderInclude,
    take: 100,
  });
  const views = orders.map((o) => buildOrderView(o));
  const active = views.filter((v) => v.isActive);
  const past = views.filter((v) => !v.isActive);
  if (filter === 'active') return { active, past: [], orders: active };
  if (filter === 'past') return { active: [], past, orders: past };
  return { active, past, orders: views };
}

export async function cancelOrder(userId: string, orderRef: string, reason?: string) {
  const order = await findUserOrder(userId, orderRef);
  if (!order) throw new AppError('NOT_FOUND', 'Order not found.', 404);

  const status = order.status as OrderStatus;
  if (!(CANCELLABLE_ORDER_STATUSES as string[]).includes(status)) {
    const why =
      status === 'DELIVERED'
        ? 'It has already been delivered.'
        : status === 'CANCELLED'
          ? 'It was already cancelled.'
          : status === 'OUT_FOR_DELIVERY'
            ? 'It is already out for delivery and can no longer be cancelled.'
            : 'It can no longer be cancelled.';
    throw new AppError('ORDER_NOT_CANCELLABLE', `Order ${order.orderNumber} cannot be cancelled. ${why}`, 409, {
      status,
    });
  }

  const now = new Date();
  const cancelReason = reason?.trim() || 'Cancelled by customer';

  await prisma.$transaction(async (tx) => {
    // Guarded transition: only succeeds if the order is still in the status we validated.
    const res = await tx.order.updateMany({
      where: { id: order.id, userId, status },
      data: { status: 'CANCELLED', cancelledAt: now, cancelReason },
    });
    if (res.count !== 1) {
      throw new AppError('INVALID_ORDER_STATE', 'The order status changed while cancelling. Please refresh and try again.', 409);
    }
    await tx.orderStatusHistory.create({
      data: { orderId: order.id, status: 'CANCELLED', note: cancelReason, createdAt: now },
    });
  });

  events.emitOrderStatus({
    orderId: order.id,
    orderNumber: order.orderNumber,
    userId,
    status: 'CANCELLED',
    previousStatus: status,
    at: now.toISOString(),
  });

  const updated = await findUserOrder(userId, order.id);
  return {
    order: buildOrderView(updated!),
    message: `Order ${order.orderNumber} has been cancelled.`,
  };
}

export { cartInclude, orderInclude };
export type { OrderWithDetails };
