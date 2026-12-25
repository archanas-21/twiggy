import { formatINR, type Allergen, type Diet } from '@twiggy/shared';
import { computeTotals, type CartViewJson, type CartItemViewJson, type OrderViewJson } from '@twiggy/core';
import type { GenieMcp } from './mcpClient';
import { nameHasToken, parseMessage, type ParsedMessage } from './nlu';
import type {
  AddToCartPayload,
  CancelOrderPayload,
  CartPayload,
  GenieEvent,
  GetMenuPayload,
  McpDish,
  McpRestaurantSummary,
  PlaceOrderPayload,
  PlannerState,
  PreviewPayload,
  PreviewSummary,
  PreviewUi,
  SearchRestaurantsPayload,
  TrackOrderPayload,
  TurnContext,
} from './types';

export interface TurnIO {
  mcp: GenieMcp;
  ctx: TurnContext;
  emit: (e: GenieEvent) => void;
}

export interface TurnResult {
  text: string;
  state: PlannerState;
  needsUserResponse: boolean;
  cart: CartViewJson | null;
  preview: PreviewUi | null;
  order: OrderViewJson | null;
  activeOrderId?: string | null;
  refreshMemory?: boolean;
}

// ──────────────────────────────────────────────────────────────
// Pure helpers
// ──────────────────────────────────────────────────────────────

const ALLERGEN_NAME_GUARDS: Record<Allergen, RegExp> = {
  peanut: /peanut|groundnut|moongphali|chikki|satay/i,
  tree_nut: /\bnuts?\b|cashew|almond|badam|walnut|pistachio|kaju|chikki/i,
  dairy: /paneer|butter|makhani|malai|rasmalai|gulab jamun|custard|brownie|cheese|curd|dahi|lassi|kulfi|milk|cream|kheer|rabri|raita|chocolate/i,
  egg: /\begg\b|omelette|omelet|mayonnaise|mayo|pastry/i,
  gluten: /paratha|naan|noodle|bhature|\bpav\b|bread|brownie|cake|pasta|pizza|\broll\b|kathi|sandwich|\bbun\b|samosa|burger|momo/i,
  soy: /soy|soya|tofu|manchurian|chilli paneer|hakka|schezwan|fried rice|noodle/i,
  shellfish: /prawn|crab|fish|shrimp|lobster|seafood|squid/i,
};

const DIET_LABEL: Record<Diet | 'vegan', string> = {
  veg: 'vegetarian',
  jain: 'Jain',
  eggetarian: 'eggetarian',
  nonveg: 'non-vegetarian',
  vegan: 'vegan',
};

const DIET_ALLOWED_VEG_TYPES: Record<'veg' | 'jain' | 'eggetarian' | 'vegan', string[]> = {
  veg: ['veg'],
  jain: ['veg'],
  eggetarian: ['veg', 'egg'],
  vegan: ['veg'],
};

/** Each city has ~20 restaurants; scanning a full page keeps safety refusals accurate. */
const CITY_SCAN_LIMIT = 20;

interface ExtraCheck {
  ok: boolean;
  kind?: 'diet' | 'allergen';
  detail?: string;
}

/** Extra constraints stated in THIS message on top of the user's saved profile. */
function checkExtras(d: McpDish, p: ParsedMessage): ExtraCheck {
  const ex = p.dietConstraint;
  if (ex) {
    if (!DIET_ALLOWED_VEG_TYPES[ex].includes(d.vegType)) return { ok: false, kind: 'diet', detail: ex };
    if (ex === 'jain' && !d.jainFriendly) return { ok: false, kind: 'diet', detail: 'jain' };
    if (ex === 'vegan') {
      if (d.allergenInfoStatus !== 'known' || d.allergens == null) return { ok: false, kind: 'diet', detail: 'vegan' };
      if (d.allergens.includes('dairy') || d.allergens.includes('egg')) return { ok: false, kind: 'diet', detail: 'vegan' };
    }
  }
  for (const a of p.extraAllergens) {
    // Fail closed: unknown/uncertain allergen metadata is never treated as safe.
    if (d.allergenInfoStatus !== 'known' || d.allergens == null) return { ok: false, kind: 'allergen', detail: a };
    if (d.allergens.includes(a) || (d.crossContamination ?? []).includes(a)) return { ok: false, kind: 'allergen', detail: a };
    if (ALLERGEN_NAME_GUARDS[a].test(d.name)) return { ok: false, kind: 'allergen', detail: a };
  }
  return { ok: true };
}

function toPreviewUi(pp: PreviewPayload): PreviewUi {
  return {
    restaurant: { id: pp.restaurant.id, name: pp.restaurant.name, city: pp.restaurant.city, cuisine: pp.restaurant.cuisine },
    items: pp.items.map((i) => ({ dishId: i.dishId, name: i.name, quantity: i.quantity, unitPrice: i.unitPrice, lineTotal: i.lineTotal })),
    totals: pp.totals,
    etaMinutes: pp.eta_minutes,
    address: { label: pp.address.label, line1: pp.address.line1, area: pp.address.area, city: pp.address.city },
    requiresExtraConfirmation: pp.requires_extra_confirmation,
    expiresAt: pp.expires_at,
    highValueThreshold: pp.high_value_threshold,
  };
}

function toPreviewSummary(pp: PreviewPayload, budgetWarning?: string): PreviewSummary {
  return {
    confirmationId: pp.confirmation_id,
    expiresAt: pp.expires_at,
    total: pp.totals.total,
    subtotal: pp.totals.subtotal,
    restaurantId: pp.restaurant.id,
    restaurantName: pp.restaurant.name,
    itemCount: pp.item_count,
    etaMinutes: pp.eta_minutes,
    highValue: pp.high_value,
    addressLabel: pp.address.label,
    budgetWarning,
  };
}

function fmtTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  } catch {
    return '';
  }
}

function totalForOne(price: number, qty: number): number {
  return computeTotals(price * qty).total.toNumber();
}

function cleanForEcho(text: string): string {
  return text.replace(/[<>{}`\\]/g, '').slice(0, 60);
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

// ──────────────────────────────────────────────────────────────
// Deterministic local planner (always talks to the real MCP server)
// ──────────────────────────────────────────────────────────────

export async function runLocalTurn(io: TurnIO): Promise<TurnResult> {
  const { mcp, ctx, emit } = io;
  const p = parseMessage(ctx.userText);
  const state: PlannerState = {
    ...ctx.state,
    pending: ctx.state.pending ? { ...ctx.state.pending } : null,
  };
  state.turns = (state.turns ?? 0) + 1;
  state.lang = p.language;
  state.lastQuery = ctx.userText.slice(0, 200);

  let cart: CartViewJson | null = null;
  let previewUi: PreviewUi | null = null;
  let order: OrderViewJson | null = null;
  let activeOrderId: string | null | undefined;
  let refreshMemory = false;

  const cache = new Map<string, Promise<unknown>>();
  const call = <T>(name: string, args: Record<string, unknown> = {}): Promise<import('./types').ToolCallResult<T>> => {
    // Reuse read-only MCP results within one turn (same user, same session) to avoid redundant round-trips.
    if (name !== 'search_restaurants' && name !== 'get_menu') return mcp.call<T>(name, args);
    const key = `${name}:${JSON.stringify(args)}`;
    let pendingCall = cache.get(key);
    if (!pendingCall) {
      pendingCall = mcp.call(name, args);
      cache.set(key, pendingCall);
    }
    return pendingCall as Promise<import('./types').ToolCallResult<T>>;
  };
  const hi = (en: string, hiText: string) => (p.language === 'hi' ? hiText : en);

  const done = (text: string): TurnResult => ({
    text,
    state,
    needsUserResponse: state.pending !== null,
    cart,
    preview: previewUi,
    order,
    activeOrderId,
    refreshMemory,
  });

  async function loadCart(): Promise<CartViewJson | null> {
    const res = await call<CartPayload>('view_cart');
    if (res.ok) {
      cart = res.data;
      emit({ type: 'cart', cart });
    }
    return cart;
  }

  function budgetWarning(pp: PreviewPayload): string | undefined {
    const b = ctx.profile.budget;
    if (b != null && pp.totals.total > b) {
      return `Heads-up: ${formatINR(pp.totals.total)} is above your usual budget of ${formatINR(b)}. I won't change your budget — only order if you're happy with this total.`;
    }
    return undefined;
  }

  function previewBody(pp: PreviewPayload): string {
    const lines = pp.items.map(
      (it) => `• ${it.quantity} × ${it.name} — ${formatINR(it.unitPrice)} each = ${formatINR(it.lineTotal)}`,
    );
    lines.push(
      `Subtotal ${formatINR(pp.totals.subtotal)} + delivery ${formatINR(pp.totals.deliveryFee)} + packaging ${formatINR(pp.totals.packagingFee)} + tax ${formatINR(pp.totals.tax)} = Total ${formatINR(pp.totals.total)}`,
    );
    lines.push(
      `ETA ~${pp.eta_minutes} min · Deliver to: ${pp.address.label}, ${pp.address.line1}, ${pp.address.area}, ${pp.address.city}`,
    );
    return lines.join('\n');
  }

  function previewErrorText(res: { error?: { code?: string; message?: string; details?: Record<string, unknown> } }): string {
    const code = res.error?.code ?? 'ERROR';
    const d = (res.error?.details ?? {}) as Record<string, unknown>;
    switch (code) {
      case 'BUDGET_EXCEEDED':
        return `That order would total ${formatINR(Number(d.total ?? 0))}, which is above your budget of ${formatINR(Number(d.budget ?? 0))}. I won't raise your budget on my own — tell me a higher budget you're comfortable with, or ask for something cheaper.`;
      case 'CART_EMPTY':
        return 'Your cart is empty right now. Tell me what you would like to order and I will prepare a preview.';
      case 'RESTAURANT_CLOSED':
        return `${res.error?.message ?? 'That restaurant is currently closed.'} I can't place orders with closed restaurants — want me to find an open alternative?`;
      case 'DELIVERY_UNAVAILABLE':
        return `${res.error?.message ?? 'That restaurant does not deliver to your address.'} Want me to find something from a restaurant that delivers to ${ctx.profile.city}?`;
      default:
        return `I couldn't prepare the order preview: ${res.error?.message ?? 'please try again'}.`;
    }
  }

  // ── Preview + confirmation gate (two-gate for >₹2,000) ────────────────
  async function previewAndGate(opts: { budget?: number; intro?: string } = {}): Promise<TurnResult> {
    const args: Record<string, unknown> = {};
    if (opts.budget !== undefined) args.budget = opts.budget;
    const res = await call<PreviewPayload>('preview_order', args);
    if (!res.ok) {
      state.pending = null;
      state.lastPreview = null;
      return done(`${opts.intro ? `${opts.intro}\n\n` : ''}${previewErrorText(res)}`);
    }
    const pp = res.data;
    previewUi = toPreviewUi(pp);
    emit({ type: 'preview', preview: previewUi });
    const warn = budgetWarning(pp);
    state.lastPreview = toPreviewSummary(pp, warn);
    state.lastRestaurantId = pp.restaurant.id;
    const intro = opts.intro ? `${opts.intro}\n\n` : '';

    if (pp.requires_extra_confirmation) {
      state.pending = {
        kind: 'high_value',
        total: pp.totals.total,
        restaurantName: pp.restaurant.name,
        itemCount: pp.item_count,
        budgetWarning: warn,
      };
      return done(
        `${intro}Here's your itemized preview from ${pp.restaurant.name}:\n${previewBody(pp)}${warn ? `\n${warn}` : ''}\n\nThis total (${formatINR(pp.totals.total)}) is above ${formatINR(pp.high_value_threshold)}, so it needs an extra explicit confirmation from you. Please confirm you want to place this order for exactly ${formatINR(pp.totals.total)} — reply "yes" to confirm the total, or "no" to cancel.`,
      );
    }

    state.pending = {
      kind: 'confirm',
      confirmationId: pp.confirmation_id!,
      expiresAt: pp.expires_at!,
      preview: state.lastPreview,
    };
    return done(
      `${intro}Here's your itemized preview from ${pp.restaurant.name}:\n${previewBody(pp)}${warn ? `\n${warn}` : ''}\n\n${hi('Shall I place this order? Reply "yes" to confirm — I\'ll only place it after your approval.', 'Order place kar doon? Confirm karne ke liye "haan" ya "yes" likho — aapki approval ke bina order nahi hoga.')}`,
    );
  }

  function placedText(o: OrderViewJson): string {
    const eta = o.remainingMinutes ?? o.etaMinutes;
    return `Order ${o.orderNumber} is placed at ${o.restaurant.name} — ${o.itemCount} item(s), total ${formatINR(o.totals.total)}, ETA ~${eta} min.\nYou can follow it here with "track my order" (order ref ${o.orderNumber}) or from the Orders page. Payment is on delivery.`;
  }

  async function placeWith(confirmationId: string): Promise<TurnResult> {
    const res = await call<PlaceOrderPayload>('place_order', { confirmation_id: confirmationId });
    if (res.ok) {
      order = res.data.order;
      emit({ type: 'order', order, reason: 'placed' });
      state.pending = null;
      state.lastPreview = null;
      state.lastOrderRef = order.orderNumber;
      state.lastAddedDishId = undefined;
      activeOrderId = order.id;
      refreshMemory = true;
      await loadCart();
      return done(placedText(order));
    }
    const code = res.error?.code;
    state.pending = null;
    if (code === 'CONFIRMATION_EXPIRED' || code === 'CONFIRMATION_INVALIDATED' || code === 'CONFIRMATION_MISMATCH') {
      state.lastPreview = null;
      const c = await loadCart();
      if (!c || c.empty) return done('That confirmation is no longer valid and your cart is now empty, so there is nothing to place.');
      return previewAndGate({
        intro:
          code === 'CONFIRMATION_EXPIRED'
            ? 'That confirmation had expired, so I refreshed the preview for your current cart. Nothing was charged or ordered.'
            : 'Your cart changed after the preview was created, so the old confirmation was invalidated. Here is the updated preview.',
      });
    }
    if (code === 'CONFIRMATION_USED') {
      return done('That confirmation was already used to place an order, so I did not place a duplicate. Ask me to track your order or start a new one.');
    }
    if (code === 'HIGH_VALUE_CONFIRMATION_REQUIRED') {
      return done(`This order needs the extra confirmation for orders above the high-value limit. ${res.error?.message ?? ''} Please tell me again that you confirm this order and I'll handle the extra step.`);
    }
    return done(`I couldn't place the order: ${res.error?.message ?? 'unknown error'}. Nothing was ordered.`);
  }

  // ── Pending-state continuations ─────────────────────────────────────────
  const pending = state.pending;
  if (pending?.kind === 'confirm') {
    if (p.isConfirmation) return placeWith(pending.confirmationId);
    if (p.isRejection) {
      state.pending = null;
      state.lastPreview = null;
      await loadCart();
      return done(
        hi(
          "No problem — I won't place the order. Your cart is still saved, so tell me what you'd like to change or say \"yes\" later when you're ready.",
          'Theek hai, maine order place nahi kiya. Cart saved hai — kuch change karna ho to batao.',
        ),
      );
    }
    state.pending = null;
  } else if (pending?.kind === 'high_value') {
    if (p.isConfirmation) {
      const pv = await call<PreviewPayload>('preview_order', { high_value_confirmation: true });
      if (!pv.ok || !pv.data.confirmation_id) {
        state.pending = null;
        return done(previewErrorText(pv));
      }
      previewUi = toPreviewUi(pv.data);
      emit({ type: 'preview', preview: previewUi });
      return placeWith(pv.data.confirmation_id);
    }
    if (p.isRejection) {
      state.pending = null;
      state.lastPreview = null;
      await loadCart();
      return done(hi("Understood — I won't place this order. Your cart is unchanged.", 'Theek hai, ye order place nahi karunga. Cart waisa hi hai.'));
    }
    state.pending = null;
  } else if (pending?.kind === 'substitute') {
    if (p.isConfirmation) {
      const res = await call<AddToCartPayload>('add_to_cart', {
        dish_id: pending.dishId,
        quantity: pending.quantity,
        mode: 'set',
        clear_cart: pending.clearCart,
      });
      state.pending = null;
      if (!res.ok) return done(`I couldn't add ${pending.dishName}: ${res.error?.message ?? 'unknown error'}.`);
      cart = res.data.cart;
      emit({ type: 'cart', cart });
      state.lastAddedDishId = pending.dishId;
      state.lastRestaurantId = pending.restaurantId;
      return previewAndGate({
        intro: `Added ${pending.quantity} × ${pending.dishName} from ${pending.restaurantName}${pending.reason ? ` (${pending.reason})` : ''}.`,
      });
    }
    if (p.isRejection) {
      state.pending = null;
      await loadCart();
      return done(hi('Okay — I left your cart as it was.', 'Theek hai, cart waisa hi hai.'));
    }
    state.pending = null;
  } else if (pending?.kind === 'clarify') {
    state.pending = null;
  }

  // ── Pure conversation acts ──────────────────────────────────────────────
  const hasOrderingContent =
    p.dishKeywords.length > 0 ||
    Boolean(
      p.cuisine ||
        p.category ||
        p.meal ||
        p.budget ||
        p.maxEtaMinutes ||
        p.spicy ||
        p.restaurantQuery ||
        p.extraAllergens.length ||
        p.wantsRecommendation ||
        p.wantsCheaper ||
        p.swap ||
        p.removeKeyword ||
        p.setQuantity !== undefined ||
        p.historyQuery ||
        p.trackQuery ||
        p.cancelQuery,
    );

  if (p.isGreeting && !hasOrderingContent) {
    const d = ctx.profile;
    const bits: string[] = [`${d.city}`];
    bits.push(`${DIET_LABEL[d.diet]} preference`);
    if (d.allergens.length > 0) bits.push(`allergies: ${d.allergens.join(', ')}`);
    if (d.budget != null) bits.push(`usual budget ${formatINR(d.budget)}`);
    return done(
      hi(
        `Hi! I'm Genie, your Twiggy ordering assistant. I'll use your profile (${bits.join(' · ')}) to keep every order safe. What are you craving — a dish, a cuisine, or a budget?`,
        `Namaste! Main Genie hoon, aapka Twiggy ordering assistant. Aapki profile (${bits.join(' · ')}) ke hisaab se main safe order karunga. Kya khaana hai — koi dish, cuisine ya budget batao?`,
      ),
    );
  }

  if (p.isThanks && !hasOrderingContent) {
    return done(
      hi(
        "You're welcome! Anything else you'd like to order or track?",
        'Koi baat nahi! Aur kuch order karna hai ya track karna hai?',
      ),
    );
  }

  if (p.isConfirmation) {
    return done(
      hi(
        "There's nothing waiting for your confirmation right now — nothing was ordered. Tell me what you'd like to eat and I'll prepare a preview for you to approve.",
        'Abhi confirm karne ke liye kuch pending nahi hai — kuch order nahi hua. Batao kya khana hai, main preview bana deta hoon.',
      ),
    );
  }

  if (p.isRejection) {
    return done(
      hi(
        'Okay — nothing has been ordered. What would you like to do instead?',
        'Theek hai — kuch order nahi kiya. Ab kya karna hai?',
      ),
    );
  }

  // ── History ("what did I order last time?") ─────────────────────────────
  if (p.historyQuery) {
    const mem = ctx.memory;
    if (!mem || mem.orderCount === 0) {
      return done(
        hi(
          "You haven't placed any orders on Twiggy yet, so there's no order history to look at. Want me to find something to try first?",
          'Aapne Twiggy pe abhi tak koi order nahi kiya, to history khaali hai. Pehla order karein?',
        ),
      );
    }
    const items = mem.lastOrderItems.map((i) => `${i.quantity} × ${i.name}`).join(', ');
    const when = mem.lastOrderAt ? new Date(mem.lastOrderAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    const fav = mem.favoriteRestaurants[0];
    const lines = [
      `Your last order was from ${mem.lastRestaurantName}${when ? ` on ${when}` : ''}: ${items}${mem.lastOrderTotal != null ? ` — total ${formatINR(mem.lastOrderTotal)}` : ''}.`,
    ];
    if (fav) lines.push(`You've ordered from ${fav.name} ${fav.count} time${fav.count === 1 ? '' : 's'}; ${mem.favoriteDishes[0] ? `your most-ordered dish is ${mem.favoriteDishes[0].name}` : `favourite cuisine is ${mem.favoriteCuisines[0]?.cuisine ?? fav.cuisine}`}.`);
    lines.push(`Want the same again? Just say "order ${mem.lastOrderItems[0]?.name ?? 'my usual'}" and I'll check it's still safe for your profile.`);
    return done(lines.join('\n'));
  }

  // ── Track order ─────────────────────────────────────────────────────────
  if (p.trackQuery) {
    const res = await call<TrackOrderPayload>('track_order', p.orderRef ? { order_id: p.orderRef } : {});
    if (!res.ok) {
      return done(
        hi(
          p.orderRef
            ? `I couldn't find order ${p.orderRef} on your account. Double-check the order reference (it looks like TWG-XXXXXX).`
            : "You don't have any orders to track yet. Once you place an order, I can follow its status live here.",
          p.orderRef ? `Order ${p.orderRef} aapke account pe nahi mila.` : 'Track karne ke liye koi order nahi hai abhi.',
        ),
      );
    }
    order = res.data.order;
    emit({ type: 'order', order, reason: 'tracked' });
    if (res.data.active) activeOrderId = order.id;
    state.lastOrderRef = order.orderNumber;
    const steps = order.timeline
      .map((s) => `${s.done ? '✓' : '○'} ${s.label}${s.at ? ` (${fmtTime(s.at)})` : ''}`)
      .join('\n');
    return done(`${res.data.note}\n${order.restaurant.name} · ${order.itemCount} item(s) · ${formatINR(order.totals.total)}\n${steps}`);
  }

  // ── Cancel order ────────────────────────────────────────────────────────
  if (p.cancelQuery) {
    const t = await call<TrackOrderPayload>('track_order', p.orderRef ? { order_id: p.orderRef } : {});
    if (!t.ok) {
      return done(
        hi(
          p.orderRef
            ? `I couldn't find order ${p.orderRef} on your account, so there's nothing to cancel.`
            : "You don't have any orders to cancel.",
          'Cancel karne ke liye koi order nahi mila.',
        ),
      );
    }
    const ord = t.data.order;
    order = ord;
    emit({ type: 'order', order: ord, reason: 'tracked' });
    if (!ord.isActive) {
      return done(
        hi(
          `Your latest order ${ord.orderNumber} at ${ord.restaurant.name} is already ${ord.statusLabel.toLowerCase()}, so there's nothing to cancel.`,
          `Aapka order ${ord.orderNumber} already ${ord.statusLabel.toLowerCase()} hai, cancel nahi ho sakta.`,
        ),
      );
    }
    if (!ord.canCancel) {
      return done(
        hi(
          `Order ${ord.orderNumber} is already ${ord.statusLabel.toLowerCase()} and can no longer be cancelled online.`,
          `Order ${ord.orderNumber} ab ${ord.statusLabel.toLowerCase()} hai, cancel nahi ho sakta.`,
        ),
      );
    }
    const cres = await call<CancelOrderPayload>('cancel_order', { order_id: ord.id, reason: 'Cancelled by customer via Genie' });
    if (!cres.ok) {
      return done(`I couldn't cancel order ${ord.orderNumber}: ${cres.error?.message ?? 'unknown error'}.`);
    }
    order = cres.data.order;
    emit({ type: 'order', order, reason: 'cancelled' });
    state.lastOrderRef = order.orderNumber;
    const cancelledMsg = cres.data.message && /cancel/i.test(cres.data.message) ? cres.data.message : `Order ${order.orderNumber} from ${order.restaurant.name} has been cancelled.`;
    return done(`${cancelledMsg} Nothing will be charged.`);
  }

  // ── Remove an item ──────────────────────────────────────────────────────
  if (p.removeKeyword) {
    const c = await loadCart();
    if (!c || c.empty) {
      return done(hi("Your cart is empty — there's nothing to remove.", 'Cart khaali hai, hatane ke liye kuch nahi.'));
    }
    const kw = p.removeKeyword;
    const matches = c.items.filter((it) => nameHasToken(it.name, kw));
    if (matches.length === 0) {
      return done(
        `I couldn't find "${cleanForEcho(kw)}" in your cart. You currently have: ${c.items.map((i) => `${i.quantity} × ${i.name}`).join(', ')}.`,
      );
    }
    for (const m of matches) {
      const res = await call<AddToCartPayload>('add_to_cart', { dish_id: m.dishId, quantity: 0 });
      if (res.ok) {
        cart = res.data.cart;
        emit({ type: 'cart', cart });
      }
    }
    const names = joinNames(matches.map((m) => m.name));
    state.lastPreview = null;
    if (!cart || cart.empty) {
      return done(`Removed ${names} from your cart. Your cart is now empty.`);
    }
    return previewAndGate({ budget: p.budget, intro: `Removed ${names} from your cart.` });
  }

  // ── "Make it two" ───────────────────────────────────────────────────────
  if (p.setQuantity !== undefined && p.dishKeywords.length === 0) {
    const c = await loadCart();
    if (!c || c.empty) {
      state.pending = { kind: 'clarify', reason: 'make_it_two_empty' };
      return done(
        `Your cart is empty right now, so there's nothing to change to ${p.setQuantity}. What would you like to order? I'll set the quantity to ${p.setQuantity}.`,
      );
    }
    let target: CartItemViewJson | undefined;
    if (c.items.length === 1) target = c.items[0];
    else target = c.items.find((i) => i.dishId === state.lastAddedDishId);
    if (!target) {
      return done(
        `You have ${c.items.length} different items in your cart — which one should I make ${p.setQuantity}? You have: ${c.items.map((i) => `${i.name} (×${i.quantity})`).join(', ')}.`,
      );
    }
    const res = await call<AddToCartPayload>('add_to_cart', { dish_id: target.dishId, quantity: p.setQuantity, mode: 'set' });
    if (!res.ok) {
      return done(`I couldn't update ${target.name}: ${res.error?.message ?? 'unknown error'}.`);
    }
    cart = res.data.cart;
    emit({ type: 'cart', cart });
    state.lastAddedDishId = target.dishId;
    return previewAndGate({
      budget: p.budget,
      intro: `Updated your cart: ${target.name} is now ×${p.setQuantity} (was ×${target.quantity}).`,
    });
  }

  // ── Swap ("swap the paneer for something less spicy") ───────────────────
  if (p.swap) {
    return runSwap(p.swap.keyword, p.swap.direction, p.budget);
  }

  // ── "Find something cheaper" ────────────────────────────────────────────
  if (p.wantsCheaper) {
    const c = await loadCart();
    if (c && !c.empty) return runCheaper(p.budget);
    const searchSignals = p.dishKeywords.length > 0 || Boolean(p.cuisine || p.category || p.budget || p.meal || p.restaurantQuery);
    if (!searchSignals) {
      return done(
        hi(
          `Your cart is empty, so there's nothing to make cheaper yet. Tell me what you're craving and a budget (e.g. "a paneer dish under ₹300") and I'll find the cheapest safe option.`,
          'Cart khaali hai, sasta karne ke liye kuch nahi. Batao kya khaana hai aur budget kitna hai (jaise "paneer under ₹300"), main sabse sasta safe option dhoondh dunga.',
        ),
      );
    }
    return runOrderFlow(p, { additive: false, cheapestFirst: true });
  }

  // ── "Also add ..." ──────────────────────────────────────────────────────
  if (p.additive) {
    const c = await loadCart();
    if (p.dishKeywords.length === 0 && p.quantity === undefined) {
      if (!c || c.empty) {
        return done(
          hi(
            "Your cart is empty — tell me which dish you'd like to add and I'll take care of it.",
            'Cart khaali hai — kaunsi dish add karni hai batao.',
          ),
        );
      }
      const target = c.items.find((i) => i.dishId === state.lastAddedDishId) ?? (c.items.length === 1 ? c.items[0] : undefined);
      if (!target) {
        return done(`Which item should I add one more of? You have: ${c.items.map((i) => `${i.name} (×${i.quantity})`).join(', ')}.`);
      }
      const res = await call<AddToCartPayload>('add_to_cart', { dish_id: target.dishId, quantity: p.quantity ?? 1, mode: 'add' });
      if (!res.ok) return done(`I couldn't add more of ${target.name}: ${res.error?.message ?? 'unknown error'}.`);
      cart = res.data.cart;
      emit({ type: 'cart', cart });
      const updated = cart?.items.find((i) => i.dishId === target.dishId);
      return previewAndGate({ intro: `Added one more ${target.name} — now ×${updated?.quantity ?? target.quantity + (p.quantity ?? 1)} in your cart.` });
    }
    return runOrderFlow(p, { additive: true });
  }

  // ── New order / recommendation request ──────────────────────────────────
  return runOrderFlow(p, { additive: false });

  // ══════════════════════════════════════════════════════════════════════
  // Ordering helpers (closures over cart/state/emit)
  // ══════════════════════════════════════════════════════════════════════

  async function swapItem(oldItem: CartItemViewJson, newDishId: string, newQty: number, intro: string, budget?: number): Promise<TurnResult> {
    const addRes = await call<AddToCartPayload>('add_to_cart', { dish_id: newDishId, quantity: newQty, mode: 'set' });
    if (!addRes.ok) {
      return done(`I couldn't add the replacement: ${addRes.error?.message ?? 'unknown error'}. Your cart is unchanged.`);
    }
    const delRes = await call<AddToCartPayload>('add_to_cart', { dish_id: oldItem.dishId, quantity: 0 });
    cart = delRes.ok ? delRes.data.cart : addRes.data.cart;
    emit({ type: 'cart', cart });
    state.lastAddedDishId = newDishId;
    return previewAndGate({ budget, intro });
  }

  async function runSwap(keyword: string, direction: 'mild' | 'spicy', budget?: number): Promise<TurnResult> {
    const c = await loadCart();
    if (!c || c.empty || !c.restaurant) {
      return done(
        hi(
          "Your cart is empty, so there's nothing to swap yet. Tell me what you'd like to order first.",
          'Cart khaali hai, swap karne ke liye kuch nahi. Pehle batao kya order karna hai.',
        ),
      );
    }
    const target = c.items.find((i) => nameHasToken(i.name, keyword));
    if (!target) {
      return done(
        `I don't see any "${cleanForEcho(keyword)}" in your cart, so I didn't change anything. You currently have: ${c.items.map((i) => `${i.quantity} × ${i.name}`).join(', ')}.`,
      );
    }
    const restaurantId = c.restaurant.id;
    const menu = await call<GetMenuPayload>('get_menu', { restaurant_id: restaurantId, safe_only: true });
    if (!menu.ok) return done(`I couldn't load the menu at ${c.restaurant.name}: ${menu.error?.message ?? 'unknown error'}.`);
    const dishes = menu.data.dishes.filter((d) => d.available && d.safe && d.id !== target.dishId);
    const better = (d: McpDish) => (direction === 'mild' ? d.spiceLevel < target.spiceLevel : d.spiceLevel > target.spiceLevel);
    const byBest = (a: McpDish, b: McpDish) =>
      direction === 'mild'
        ? a.spiceLevel - b.spiceLevel || b.rating - a.rating || a.price - b.price
        : b.spiceLevel - a.spiceLevel || b.rating - a.rating;

    let pool = dishes.filter((d) => nameHasToken(d.name, keyword) && better(d));
    let note = '';
    if (pool.length === 0) {
      pool = dishes.filter((d) => d.category === target.category && better(d));
      if (pool.length > 0) {
        note = `There's no ${direction === 'mild' ? 'milder' : 'spicier'} "${cleanForEcho(keyword)}" at ${c.restaurant.name}, so I picked a different ${target.category} dish instead:`;
      }
    }
    pool.sort(byBest);
    if (pool.length === 0) {
      const alt = await findAlternativeElsewhere(keyword, direction, target.spiceLevel, restaurantId);
      if (alt) {
        state.pending = {
          kind: 'substitute',
          dishId: alt.dish.id,
          dishName: alt.dish.name,
          restaurantId: alt.restaurant.id,
          restaurantName: alt.restaurant.name,
          quantity: target.quantity,
          price: alt.dish.price,
          reason: `${direction === 'mild' ? 'milder' : 'spicier'} alternative`,
          clearCart: true,
        };
        return done(
          `${c.restaurant.name} has no dish that is ${direction === 'mild' ? 'less spicy' : 'spicier'} than ${target.name} (spice level ${target.spiceLevel}/5).\nClosest safe option elsewhere: ${alt.dish.name} (spice ${alt.dish.spiceLevel}/5, ${formatINR(alt.dish.price)}) at ${alt.restaurant.name} (${alt.restaurant.cuisine}, ${alt.restaurant.rating.toFixed(1)}★, ~${alt.dish.etaMinutes} min).\nShall I swap to ${target.quantity} × ${alt.dish.name} from ${alt.restaurant.name} instead? Reply "yes" to replace your cart with it, or "no" to keep your current cart.`,
        );
      }
      return done(
        `I couldn't find a ${direction === 'mild' ? 'less spicy' : 'spicier'} safe alternative to ${target.name} at ${c.restaurant.name} or at another open restaurant in ${ctx.profile.city}. Your cart is unchanged.`,
      );
    }
    const pick = pool[0];
    const intro = `Swapped ${target.name} (spice ${target.spiceLevel}/5) for ${pick.name} (spice ${pick.spiceLevel}/5, ${formatINR(pick.price)} each) × ${target.quantity} at ${c.restaurant.name}. ${note}`.trim();
    return swapItem(target, pick.id, target.quantity, intro, budget);
  }

  async function findAlternativeElsewhere(
    keyword: string,
    direction: 'mild' | 'spicy',
    level: number,
    excludeRestaurantId: string,
  ): Promise<{ dish: McpDish; restaurant: McpRestaurantSummary } | null> {
    const res = await call<SearchRestaurantsPayload>('search_restaurants', {
      query: keyword,
      city: ctx.profile.city,
      open_now: true,
      sort_by: 'rating',
      limit: 8,
    });
    if (!res.ok) return null;
    const found: { dish: McpDish; restaurant: McpRestaurantSummary }[] = [];
    for (const r of res.data.restaurants) {
      if (r.id === excludeRestaurantId) continue;
      const menu = await call<GetMenuPayload>('get_menu', { restaurant_id: r.id, safe_only: true });
      if (!menu.ok) continue;
      for (const d of menu.data.dishes) {
        if (!d.available || !d.safe || !nameHasToken(d.name, keyword)) continue;
        const better = direction === 'mild' ? d.spiceLevel < level : d.spiceLevel > level;
        if (better) found.push({ dish: d, restaurant: r });
      }
      if (found.length >= 6) break;
    }
    if (found.length === 0) return null;
    found.sort((a, b) =>
      direction === 'mild'
        ? a.dish.spiceLevel - b.dish.spiceLevel || b.dish.rating - a.dish.rating || a.dish.price - b.dish.price
        : b.dish.spiceLevel - a.dish.spiceLevel || b.dish.rating - a.dish.rating,
    );
    return found[0];
  }

  async function runCheaper(budget?: number): Promise<TurnResult> {
    const c = await loadCart();
    if (!c || c.empty || !c.restaurant) {
      return done('Your cart is empty, so there is nothing to make cheaper.');
    }
    const target =
      c.items.find((i) => i.dishId === state.lastAddedDishId) ?? [...c.items].sort((a, b) => b.lineTotal - a.lineTotal)[0];
    const menu = await call<GetMenuPayload>('get_menu', { restaurant_id: c.restaurant.id, safe_only: true });
    if (!menu.ok) return done(`I couldn't load the menu at ${c.restaurant.name}: ${menu.error?.message ?? 'unknown error'}.`);
    const safeDishes = menu.data.dishes.filter((d) => d.available && d.safe);
    const cheaper = safeDishes.filter((d) => d.id !== target.dishId && d.price < target.unitPrice);
    const sameCat = cheaper.filter((d) => d.category === target.category);
    const pool = (sameCat.length > 0 ? sameCat : cheaper).sort((a, b) => a.price - b.price || b.rating - a.rating);
    if (pool.length === 0) {
      const cheapest = [...safeDishes].sort((a, b) => a.price - b.price)[0];
      return done(
        `${target.name} (${formatINR(target.unitPrice)}) is already the cheapest safe option in its category at ${c.restaurant.name}${cheapest && cheapest.id !== target.dishId ? `; the lowest-priced safe dish on this menu is ${cheapest.name} at ${formatINR(cheapest.price)}` : ''}. Your cart is unchanged — want me to look at another restaurant instead?`,
      );
    }
    const pick = pool[0];
    const saving = (target.unitPrice - pick.price) * target.quantity;
    const intro = `Swapped ${target.name} (${formatINR(target.unitPrice)} each) for a cheaper safe option at ${c.restaurant.name}: ${pick.name} (${formatINR(pick.price)}, spice ${pick.spiceLevel}/5) × ${target.quantity} — you save ${formatINR(saving)}.`;
    return swapItem(target, pick.id, target.quantity, intro, budget);
  }

  interface ScanOutcome {
    candidates: { dish: McpDish; restaurant: McpRestaurantSummary }[];
    restaurantsFound: number;
  }

  async function scanDishes(opts: {
    city: string;
    cuisine?: string;
    keywords: string[];
    onlyRestaurants?: McpRestaurantSummary[];
    excludeIds?: string[];
    sortBy?: 'rating' | 'price' | 'relevance';
    safeOnly?: boolean;
    limit?: number;
    prefilter?: (d: McpDish) => boolean;
  }): Promise<ScanOutcome> {
    let restaurants: McpRestaurantSummary[] = [];
    if (opts.onlyRestaurants) {
      restaurants = opts.onlyRestaurants;
    } else {
      const args: Record<string, unknown> = {
        city: opts.city,
        open_now: true,
        sort_by: opts.sortBy ?? 'rating',
        limit: opts.limit ?? 10,
      };
      if (opts.cuisine) args.cuisine = opts.cuisine;
      const res = await call<SearchRestaurantsPayload>('search_restaurants', args);
      if (!res.ok) return { candidates: [], restaurantsFound: 0 };
      restaurants = res.data.restaurants;
    }
    const found = restaurants.length;
    const pool = restaurants.filter((r) => !opts.excludeIds?.includes(r.id)).slice(0, opts.limit ?? 10);
    const candidates: { dish: McpDish; restaurant: McpRestaurantSummary }[] = [];
    const safeOnly = opts.safeOnly !== false;
    for (const r of pool) {
      const menu = await call<GetMenuPayload>('get_menu', { restaurant_id: r.id, safe_only: safeOnly });
      if (!menu.ok) continue;
      for (const d of menu.data.dishes) {
        if (!d.available) continue;
        if (safeOnly && !d.safe) continue;
        if (opts.prefilter && !opts.prefilter(d)) continue;
        if (opts.keywords.length > 0 && !opts.keywords.every((k) => nameHasToken(d.name, k))) continue;
        candidates.push({ dish: d, restaurant: { ...menu.data.restaurant, ...r } });
      }
    }
    return { candidates, restaurantsFound: found };
  }

  async function runOrderFlow(msg: ParsedMessage, opts: { additive: boolean; cheapestFirst?: boolean }): Promise<TurnResult> {
    const city = ctx.profile.city;
    const qty = msg.quantity ?? 1;
    const keywords = msg.dishKeywords;
    const cuisine = msg.cuisine;
    const wantDessert = msg.category === 'Desserts' || cuisine === 'Desserts';
    const budget = msg.budget;

    // Truly vague request ("something nice") → one concise clarifying question.
    if (msg.vague) {
      state.pending = { kind: 'clarify', reason: 'something_nice' };
      const d = ctx.profile;
      return done(
        hi(
          `Happy to help! What are you in the mood for — a cuisine (Biryani, South Indian, Chinese, Street Food…), a dish, or a budget? I'll keep your ${DIET_LABEL[d.diet]} preference${d.allergens.length ? ` and ${d.allergens.join(', ')} allergies` : ''} in mind and deliver to ${ctx.address ? `${ctx.address.area}, ${ctx.address.city}` : city}.`,
          `Zaroor! Kya khaana hai — koi cuisine (Biryani, South Indian, Chinese…), dish ya budget? Main aapki ${DIET_LABEL[d.diet]} preference${d.allergens.length ? ` aur ${d.allergens.join(', ')} allergy` : ''} ka dhyan rakhunga.`,
        ),
      );
    }

    // Restaurant-specific request ("order from X").
    let onlyRestaurants: McpRestaurantSummary[] | undefined;
    if (msg.restaurantQuery) {
      const qClean = cleanForEcho(msg.restaurantQuery);
      const res = await call<SearchRestaurantsPayload>('search_restaurants', { query: qClean, city, open_now: true, limit: 10 });
      const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const qn = norm(qClean);
      const qt = qn.split(' ').filter(Boolean);
      const matches = (res.ok ? res.data.restaurants : []).filter((r) => {
        const n = norm(r.name);
        return n === qn || n.includes(qn) || qt.every((t) => n.split(' ').includes(t));
      });
      if (matches.length === 0) {
        const sug = await call<SearchRestaurantsPayload>('search_restaurants', { city, open_now: true, sort_by: 'rating', limit: 3 });
        const names = sug.ok ? sug.data.restaurants.map((x) => `${x.name} (${x.cuisine}, ${x.rating.toFixed(1)}★)`) : [];
        state.pending = { kind: 'clarify', reason: 'store_not_found', restaurantQuery: qClean };
        return done(
          `I couldn't find a restaurant called "${qClean}" in ${city}. ${names.length ? `Open restaurants here include: ${names.join('; ')}.` : ''} Want to order from one of those instead, or try another name?`,
        );
      }
      onlyRestaurants = matches.slice(0, 4);
    }

    // "Whatever they recommend" / "whatever you recommend" → no keyword requirement.
    const recommend = msg.wantsRecommendation || (onlyRestaurants !== undefined && keywords.length === 0);

    const passesExtras = (d: McpDish) => checkExtras(d, msg).ok;
    const passesSpice = (d: McpDish) => (msg.spicy === 'mild' ? d.spiceLevel <= 2 : msg.spicy === 'spicy' ? d.spiceLevel >= 3 : true);
    const passesEta = (d: McpDish) => (msg.maxEtaMinutes === undefined ? true : d.etaMinutes <= msg.maxEtaMinutes);
    const passesBudget = (d: McpDish) => (budget === undefined ? true : totalForOne(d.price, qty) <= budget);
    const passesDessert = (d: McpDish) => (!wantDessert ? true : d.category === 'Desserts');
    const softOk = (d: McpDish) => passesDessert(d) && passesSpice(d) && passesEta(d) && passesBudget(d);
    const prefilter = (d: McpDish) => passesExtras(d) && softOk(d);

    const scoreDish = (d: McpDish, r: McpRestaurantSummary): number => {
      let s = d.rating * 2 + r.rating * 0.6;
      if (msg.meal === 'light') {
        if (['Salads & Bowls', 'Dosa, Idli & Tiffin', 'Chaat & Street Food'].includes(d.category)) s += 4;
        if (/grilled|salad|bowl|khichdi|sprout|quinoa|millet|idli|upma|dosa|chaat/i.test(d.name)) s += 3;
        if (/fried|biryani|butter|makhani|chole bhature|pav bhaji|manchurian|fried rice/i.test(d.name)) s -= 4;
        if (d.spiceLevel <= 2) s += 1.5;
        if (d.category === 'Desserts') s -= 8;
      } else if (msg.meal === 'breakfast') {
        if (/dosa|idli|vada|upma|paratha|pav bhaji/i.test(d.name)) s += 4;
        if (d.category === 'Desserts') s -= 8;
      } else if (msg.meal === 'lunch' || msg.meal === 'dinner') {
        if (['Biryani', 'North Indian Mains', 'Indo-Chinese', 'Dosa, Idli & Tiffin', 'Salads & Bowls', 'Seafood Specials'].includes(d.category)) s += 1.5;
        if (d.category === 'Desserts' || /brownie|jamun|rasmalai|custard|chikki/i.test(d.name)) s -= 10;
      }
      if (msg.spicy === 'spicy') s += d.spiceLevel * 0.5;
      if (msg.spicy === 'mild') s -= d.spiceLevel * 0.4;
      if (msg.maxEtaMinutes) s += Math.max(0, msg.maxEtaMinutes - d.etaMinutes) * 0.08;
      s -= d.prepMinutes * 0.02;
      return s;
    };

    interface Attempt {
      cuisine?: string;
      keywords: string[];
      /** Why this attempt differs from the user's exact ask. */
      relaxed?: 'no_cuisine' | 'subset';
    }
    const attempts: Attempt[] = [];
    const seen = new Set<string>();
    const pushAttempt = (a: Attempt) => {
      const key = `${a.cuisine ?? '*'}|${a.keywords.join(',')}`;
      if (seen.has(key)) return;
      seen.add(key);
      attempts.push(a);
    };
    const exactKeywords = recommend ? [] : keywords;
    pushAttempt({ cuisine, keywords: exactKeywords });
    if (cuisine && exactKeywords.length === 0) {
      // Only cuisine was given — no fallback needed beyond this.
    }
    if (cuisine) pushAttempt({ cuisine: undefined, keywords: exactKeywords, relaxed: 'no_cuisine' });
    if (exactKeywords.length > 1) {
      for (let drop = 1; drop < exactKeywords.length; drop++) {
        pushAttempt({ cuisine: undefined, keywords: exactKeywords.slice(0, exactKeywords.length - drop), relaxed: 'subset' });
      }
      pushAttempt({ cuisine: undefined, keywords: [exactKeywords[exactKeywords.length - 1]], relaxed: 'subset' });
    }
    if (!recommend && exactKeywords.length > 0 && onlyRestaurants) {
      pushAttempt({ cuisine: undefined, keywords: [], relaxed: 'subset' });
    }

    let chosen: { dish: McpDish; restaurant: McpRestaurantSummary } | null = null;
    let chosenAttempt: Attempt | null = null;

    for (let ai = 0; ai < attempts.length; ai++) {
      const att = attempts[ai];
      const outcome = await scanDishes({
        city,
        cuisine: att.cuisine,
        keywords: att.keywords,
        onlyRestaurants,
        sortBy: opts.cheapestFirst ? 'price' : 'rating',
        safeOnly: true,
        limit: CITY_SCAN_LIMIT,
        prefilter,
      });
      if (outcome.candidates.length > 0) {
        outcome.candidates.sort((a, b) =>
          opts.cheapestFirst
            ? a.dish.price - b.dish.price || scoreDish(b.dish, b.restaurant) - scoreDish(a.dish, a.restaurant)
            : scoreDish(b.dish, b.restaurant) - scoreDish(a.dish, a.restaurant),
        );
        chosen = outcome.candidates[0];
        chosenAttempt = att;
        break;
      }
      // If the EXACT request matched dishes but every one of them is blocked by safety policy,
      // stop early and explain the refusal instead of trying weakened keyword subsets.
      if (ai === 0 && exactKeywords.length > 0) {
        const rawChecks = [
          await scanDishes({ city, cuisine: att.cuisine, keywords: att.keywords, onlyRestaurants, safeOnly: false, limit: CITY_SCAN_LIMIT, prefilter: passesDessert }),
        ];
        if (att.cuisine) {
          rawChecks.push(await scanDishes({ city, keywords: att.keywords, onlyRestaurants, safeOnly: false, limit: CITY_SCAN_LIMIT, prefilter: passesDessert }));
        }
        const raw = rawChecks.find((r) => r.candidates.length > 0);
        if (raw && raw.candidates.every((c) => !c.dish.safe || !passesExtras(c.dish))) break;
      }
    }

    if (!chosen || !chosenAttempt) {
      return explainNoMatch(msg, {
        city,
        qty,
        cuisine,
        keywords: exactKeywords,
        wantDessert,
        budget,
        onlyRestaurants,
        passesExtras,
        softOk,
        prefilter,
      });
    }

    // ── Add to cart ─────────────────────────────────────────────────────
    const before = await loadCart();
    const hadItems = Boolean(before && !before.empty);
    const displaced =
      hadItems && before && !opts.additive && before.items.length > 0
        ? `${before.items.map((i) => `${i.quantity} × ${i.name}`).join(', ')}${before.restaurant ? ` from ${before.restaurant.name}` : ''}`
        : null;

    const addArgs: Record<string, unknown> = {
      dish_id: chosen.dish.id,
      quantity: qty,
      mode: opts.additive ? 'add' : 'set',
      clear_cart: !opts.additive,
    };
    const addRes = await call<AddToCartPayload>('add_to_cart', addArgs);
    if (!addRes.ok) {
      const code = addRes.error?.code;
      if (code === 'CART_RESTAURANT_CONFLICT') {
        state.pending = {
          kind: 'substitute',
          dishId: chosen.dish.id,
          dishName: chosen.dish.name,
          restaurantId: chosen.restaurant.id,
          restaurantName: chosen.restaurant.name,
          quantity: qty,
          price: chosen.dish.price,
          reason: 'from a different restaurant',
          clearCart: true,
        };
        return done(
          `Your cart already has items${before?.restaurant ? ` from ${before.restaurant.name}` : ''}, and a cart can only hold dishes from one restaurant.\nShall I replace your cart with ${qty} × ${chosen.dish.name} (${formatINR(chosen.dish.price)} each) from ${chosen.restaurant.name}? Reply "yes" to replace, or "no" to keep your current cart.`,
        );
      }
      return done(`I couldn't add ${chosen.dish.name} to your cart: ${addRes.error?.message ?? 'unknown error'}.`);
    }
    cart = addRes.data.cart;
    emit({ type: 'cart', cart });
    state.lastAddedDishId = chosen.dish.id;
    state.lastRestaurantId = chosen.restaurant.id;

    // ── Explain the recommendation ──────────────────────────────────────
    const d = chosen.dish;
    const r = chosen.restaurant;
    const introParts: string[] = [];

    const relaxNotes: string[] = [];
    if (chosenAttempt.relaxed === 'subset' && exactKeywords.length > 0) {
      relaxNotes.push(
        `I couldn't find "${exactKeywords.join(' ')}" ${cuisine ? `in ${cuisine} restaurants ` : ''}in ${city} that fits your profile, so I picked the closest match: ${d.name}.`,
      );
    } else if (chosenAttempt.relaxed === 'no_cuisine' && cuisine) {
      relaxNotes.push(`I couldn't find a safe ${cuisine} match for that in ${city}, so here's the closest available option instead: ${d.name}.`);
    }
    if (relaxNotes.length > 0) introParts.push(`Note: ${relaxNotes.join(' ')}`);

    const why: string[] = [];
    why.push(`${r.name} (${r.cuisine}, ${r.rating.toFixed(1)}★)`);
    why.push(`dish rated ${d.rating.toFixed(1)}★`);
    why.push(`spice ${d.spiceLevel}/5`);
    why.push(d.vegType === 'veg' ? 'veg' : d.vegType === 'egg' ? 'egg' : 'non-veg');
    why.push(`~${d.etaMinutes} min`);
    const constraints: string[] = [];
    const dietShown = msg.dietConstraint ?? (ctx.profile.diet !== 'nonveg' ? ctx.profile.diet : undefined);
    if (dietShown) constraints.push(`${DIET_LABEL[dietShown]} diet`);
    const allergensShown = [...new Set([...ctx.profile.allergens, ...msg.extraAllergens])];
    if (allergensShown.length > 0) constraints.push(`free from ${allergensShown.join(', ')}`);
    if (msg.spicy === 'mild') constraints.push('mild');
    if (msg.spicy === 'spicy') constraints.push('spicy');
    if (msg.maxEtaMinutes !== undefined) constraints.push(`within ${msg.maxEtaMinutes} min`);
    if (budget !== undefined) constraints.push(`within ${formatINR(budget)}`);
    const safetyLine =
      constraints.length > 0
        ? `It passes the backend safety checks for your ${constraints.join(' · ')}.`
        : 'It passes the backend safety checks for your profile.';

    introParts.push(`I recommend ${d.name} (${formatINR(d.price)} each) from ${why.join(' · ')}. ${safetyLine}`);

    if (msg.wantsRecommendation) {
      introParts.push(`You asked for my recommendation, so I chose the best-rated safe match at ${r.name}.`);
    }
    if (displaced && !msg.additive) {
      introParts.push(`I replaced your previous cart (${displaced}) so the order contains just ${qty} × ${d.name}.`);
    }
    if (opts.additive) {
      introParts.push(`Added to your existing cart.`);
    }

    return previewAndGate({ budget, intro: introParts.join('\n') });
  }

  async function explainNoMatch(
    msg: ParsedMessage,
    ctx2: {
      city: string;
      qty: number;
      cuisine?: string;
      keywords: string[];
      wantDessert: boolean;
      budget?: number;
      onlyRestaurants?: McpRestaurantSummary[];
      passesExtras: (d: McpDish) => boolean;
      softOk: (d: McpDish) => boolean;
      prefilter: (d: McpDish) => boolean;
    },
  ): Promise<TurnResult> {
    const { city, qty, cuisine, keywords, wantDessert, budget, onlyRestaurants } = ctx2;

    // 1) Look at raw (policy-unfiltered) matches to explain safety blocks.
    let diag = await scanDishes({
      city,
      cuisine,
      keywords,
      onlyRestaurants,
      safeOnly: false,
      limit: CITY_SCAN_LIMIT,
      prefilter: (d) => (!wantDessert ? true : d.category === 'Desserts'),
    });
    if (diag.candidates.length === 0 && (cuisine || keywords.length > 0)) {
      diag = await scanDishes({
        city,
        keywords,
        onlyRestaurants,
        safeOnly: false,
        limit: CITY_SCAN_LIMIT,
        prefilter: (d) => (!wantDessert ? true : d.category === 'Desserts'),
      });
    }

    if (diag.candidates.length > 0) {
      const blocked = diag.candidates.filter((c) => !c.dish.safe || !ctx2.passesExtras(c.dish));
      if (blocked.length === diag.candidates.length) {
        // Every matching dish is unsafe for this user → explain + offer safe alternatives.
        const reasons = new Set<string>();
        for (const b of blocked) {
          for (const reason of b.dish.blockedReasons ?? []) reasons.add(reason.code);
          const extra = checkExtras(b.dish, msg);
          if (!extra.ok) reasons.add(extra.kind === 'allergen' ? 'ALLERGEN_CONFLICT' : 'DIET_CONFLICT');
        }
        const isAllergen = [...reasons].some((c) => c.startsWith('ALLERGEN'));
        const label = keywords.length > 0 ? keywords.join(' ') : cuisine ?? (wantDessert ? 'dessert' : 'that');
        const allergenList = [...new Set([...ctx.profile.allergens, ...msg.extraAllergens])];
        const whyText = isAllergen
          ? `I can't order ${label} for you: every matching dish in ${city} conflicts with your allergy profile${allergenList.length ? ` (${allergenList.join(', ')})` : ''} or has uncertain allergen data. I won't risk an allergic reaction.`
          : `I can't order ${label} for you: every matching dish in ${city} conflicts with your ${msg.dietConstraint ? DIET_LABEL[msg.dietConstraint] : DIET_LABEL[ctx.profile.diet]} diet.`;

        // Safe alternatives from the same cuisine (or same restaurant) for this user.
        const altOutcome = await scanDishes({
          city,
          cuisine,
          onlyRestaurants,
          keywords: [],
          safeOnly: true,
          limit: 6,
          prefilter: (d) => ctx2.passesExtras(d) && (!wantDessert || d.category === 'Desserts') && (budget === undefined || totalForOne(d.price, qty) <= budget),
        });
        const alts = altOutcome.candidates
          .sort((a, b) => b.dish.rating - a.dish.rating)
          .filter((c, i, arr) => arr.findIndex((x) => x.dish.name.replace(/\s*\(.*\)/, '') === c.dish.name.replace(/\s*\(.*\)/, '')) === i)
          .slice(0, 3);
        const altText =
          alts.length > 0
            ? `\nSafe alternatives you can order instead:\n${alts.map((a) => `• ${a.dish.name} — ${formatINR(a.dish.price)} at ${a.restaurant.name} (${a.restaurant.cuisine}, ${a.restaurant.rating.toFixed(1)}★, ~${a.dish.etaMinutes} min)`).join('\n')}\nTell me which one you'd like and I'll prepare it for confirmation.`
            : `\nI couldn't find a safe alternative${cuisine ? ` in ${cuisine}` : ''} either — want me to look at a different cuisine?`;
        state.pending = { kind: 'clarify', reason: 'generic' };
        return done(whyText + altText);
      }
      // Some matches were blocked but others passed safety → they failed spice/eta/budget.
      const passing = diag.candidates.filter((c) => c.dish.safe && ctx2.passesExtras(c.dish));
      const reasons: string[] = [];
      if (wantDessert && passing.length === 0) {
        // fallthrough below
      }
      const cheapest = [...passing].sort((a, b) => totalForOne(a.dish.price, qty) - totalForOne(b.dish.price, qty))[0];
      const fastest = [...passing].sort((a, b) => a.dish.etaMinutes - b.dish.etaMinutes)[0];
      const label = keywords.length > 0 ? `"${keywords.join(' ')}"` : cuisine ?? (wantDessert ? 'dessert' : 'options');
      let body: string;
      if (budget !== undefined && cheapest && totalForOne(cheapest.dish.price, qty) > budget) {
        body = `The cheapest safe ${label} option in ${city} is ${cheapest.dish.name} at ${formatINR(cheapest.dish.price)} each — ${formatINR(totalForOne(cheapest.dish.price, qty))} total for ${qty} including fees and taxes, which is above your ${formatINR(budget)} budget. I won't raise your budget without your say-so. Want me to proceed at ${formatINR(totalForOne(cheapest.dish.price, qty))}, or should I look for something else?`;
      } else if (msg.maxEtaMinutes !== undefined && fastest && fastest.dish.etaMinutes > msg.maxEtaMinutes) {
        body = `The fastest safe ${label} option in ${city} is ${fastest.dish.name} at ${fastest.restaurant.name} (~${fastest.dish.etaMinutes} min, ${formatINR(fastest.dish.price)}), which is over your ${msg.maxEtaMinutes}-minute limit. Want me to relax the time limit or try a different dish?`;
      } else if (msg.spicy && passing.length > 0) {
        const levels = [...new Set(passing.map((c) => c.dish.spiceLevel))].sort().join('/');
        body = `I couldn't find a safe ${msg.spicy === 'mild' ? 'mild (spice ≤ 2/5)' : 'spicy (spice ≥ 3/5)'} ${label} option in ${city}; the matching dishes are spice level ${levels}. Want me to relax the spice preference?`;
      } else if (budget !== undefined) {
        body = `I couldn't find a safe ${label} option in ${city} within ${formatINR(budget)} for ${qty}. Want to raise the budget or try a different dish?`;
      } else {
        body = `I found matching dishes but none passed all your filters together. Want to relax one of the filters (spice, ETA or budget)?`;
      }
      void reasons;
      state.pending = { kind: 'clarify', reason: 'generic' };
      return done(body);
    }

    // 2) No raw matches at all → cuisine/keyword availability in this city.
    const label = keywords.length > 0 ? `"${keywords.join(' ')}"` : cuisine ?? (wantDessert ? 'desserts' : 'matching dishes');
    if (onlyRestaurants) {
      const rname = onlyRestaurants[0].name;
      const altOutcome = await scanDishes({
        city,
        keywords: [],
        onlyRestaurants,
        safeOnly: true,
        limit: onlyRestaurants.length,
        prefilter: (d) => ctx2.passesExtras(d) && (!wantDessert || d.category === 'Desserts') && (budget === undefined || totalForOne(d.price, qty) <= budget),
      });
      const alts = altOutcome.candidates.sort((a, b) => b.dish.rating - a.dish.rating).slice(0, 3);
      if (alts.length > 0) {
        state.pending = { kind: 'clarify', reason: 'generic' };
        return done(
          `${rname} doesn't have any safe ${label} that fits your profile and filters. Here's what you can safely order there:\n${alts.map((a) => `• ${a.dish.name} — ${formatINR(a.dish.price)} (spice ${a.dish.spiceLevel}/5, ~${a.dish.etaMinutes} min)`).join('\n')}\nWant one of these?`,
        );
      }
      return done(`${rname} has no safe dishes matching your request right now. Want me to look at another restaurant?`);
    }

    // Does the city have this cuisine / dessert category at all?
    if (cuisine || wantDessert) {
      const cCheck = await call<SearchRestaurantsPayload>('search_restaurants', {
        city,
        cuisine: cuisine ?? 'Desserts',
        open_now: true,
        limit: 1,
      });
      const cuisineCount = cCheck.ok ? cCheck.data.total : 0;
      if (cuisineCount === 0) {
        const cuisinesRes = await call<SearchRestaurantsPayload>('search_restaurants', { city, open_now: true, limit: 10 });
        const availableCuisines = cuisinesRes.ok ? [...new Set(cuisinesRes.data.restaurants.map((r) => r.cuisine))] : [];
        state.pending = { kind: 'clarify', reason: 'generic' };
        return done(
          `There are no open ${cuisine ?? 'Desserts'} restaurants in ${city} right now${keywords.length ? `, so I can't get ${label}` : ''}.${availableCuisines.length ? ` Open cuisines here include: ${availableCuisines.join(', ')}.` : ''} Want me to find something from one of those instead?`,
        );
      }
      // Cuisine exists in city but the specific dish keyword isn't on any menu.
      const nearby = await scanDishes({
        city,
        cuisine,
        keywords: [],
        safeOnly: true,
        limit: 6,
        prefilter: (d) => ctx2.passesExtras(d) && (!wantDessert || d.category === 'Desserts') && (budget === undefined || totalForOne(d.price, qty) <= budget),
      });
      const alts = nearby.candidates
        .sort((a, b) => b.dish.rating - a.dish.rating)
        .filter((c, i, arr) => arr.findIndex((x) => x.dish.name.replace(/\s*\(.*\)/, '') === c.dish.name.replace(/\s*\(.*\)/, '')) === i)
        .slice(0, 3);
      state.pending = { kind: 'clarify', reason: 'generic' };
      return done(
        `I couldn't find ${label} on any ${cuisine ?? 'Desserts'} menu in ${city} that fits your profile${budget !== undefined ? ` and ${formatINR(budget)} budget` : ''}.${alts.length ? `\nClosest safe options in ${cuisine ?? 'Desserts'}:\n${alts.map((a) => `• ${a.dish.name} — ${formatINR(a.dish.price)} at ${a.restaurant.name} (${a.restaurant.cuisine}, ~${a.dish.etaMinutes} min)`).join('\n')}\nWant one of these instead?` : '\nWant me to look at a different cuisine?'}`,
      );
    }

    // Keywords requested, any cuisine: check whether the dish exists anywhere in the city (unfiltered).
    if (keywords.length > 0) {
      const anywhere = await scanDishes({ city, keywords, safeOnly: true, limit: CITY_SCAN_LIMIT, prefilter: (d) => ctx2.passesExtras(d) && (!wantDessert || d.category === 'Desserts') });
      if (anywhere.candidates.length > 0) {
        const cheapest = [...anywhere.candidates].sort((a, b) => totalForOne(a.dish.price, qty) - totalForOne(b.dish.price, qty))[0];
        const fastest = [...anywhere.candidates].sort((a, b) => a.dish.etaMinutes - b.dish.etaMinutes)[0];
        state.pending = { kind: 'clarify', reason: 'generic' };
        if (budget !== undefined && totalForOne(cheapest.dish.price, qty) > budget) {
          return done(
            `The cheapest safe ${label} in ${city} is ${cheapest.dish.name} at ${formatINR(cheapest.dish.price)} each — ${formatINR(totalForOne(cheapest.dish.price, qty))} total for ${qty} including fees, above your ${formatINR(budget)} budget. I won't raise your budget without your say-so. Want me to go ahead at ${formatINR(totalForOne(cheapest.dish.price, qty))} or try something else?`,
          );
        }
        if (msg.maxEtaMinutes !== undefined && fastest.dish.etaMinutes > msg.maxEtaMinutes) {
          return done(
            `The fastest safe ${label} in ${city} is ${fastest.dish.name} at ${fastest.restaurant.name} (~${fastest.dish.etaMinutes} min), over your ${msg.maxEtaMinutes}-minute limit. Want me to relax the time limit?`,
          );
        }
        if (msg.spicy) {
          return done(
            `I couldn't find a ${msg.spicy === 'mild' ? 'mild' : 'spicy'} ${label} in ${city} that fits your profile. The closest safe match is ${cheapest.dish.name} at ${cheapest.restaurant.name} (spice ${cheapest.dish.spiceLevel}/5, ${formatINR(cheapest.dish.price)}). Want me to relax the spice preference?`,
          );
        }
        return done(
          `I found ${cheapest.dish.name} at ${cheapest.restaurant.name} (${formatINR(cheapest.dish.price)}, ~${cheapest.dish.etaMinutes} min) but it didn't fit all your filters. Want me to relax one of them?`,
        );
      }
      state.pending = { kind: 'clarify', reason: 'generic' };
      return done(
        `I couldn't find ${label} in ${city} on any open restaurant's menu. Want to try a different dish or cuisine?`,
      );
    }

    // Very broad request with filters that matched nothing.
    state.pending = { kind: 'clarify', reason: 'generic' };
    return done(
      `I couldn't find anything in ${city} that fits all of those filters${budget !== undefined ? ` (budget ${formatINR(budget)})` : ''}. Want to relax the budget, spice, or time limit?`,
    );
  }
}
