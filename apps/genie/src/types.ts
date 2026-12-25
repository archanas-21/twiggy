import type {
  CartViewJson,
  MemoryData,
  OrderViewJson,
  OrderTotalsJson,
  PreviewOrderResult,
  DishView,
} from '@twiggy/core';
import type { Allergen, Diet } from '@twiggy/shared';

// ──────────────────────────────────────────────────────────────
// Streaming events (SSE) emitted while the agent works on a turn
// ──────────────────────────────────────────────────────────────

export interface PreviewUi {
  restaurant: { id: string; name: string; city: string; cuisine: string };
  items: { dishId: string; name: string; quantity: number; unitPrice: number; lineTotal: number }[];
  totals: OrderTotalsJson;
  etaMinutes: number;
  address: { label: string; line1: string; area: string; city: string };
  requiresExtraConfirmation: boolean;
  expiresAt?: string;
  highValueThreshold: number;
}

export type GenieEvent =
  | { type: 'meta'; conversationId: string; provider: 'local' | 'llm'; model: string }
  | { type: 'state'; state: string }
  | { type: 'tool_call'; id: string; name: string; arguments: Record<string, unknown> }
  | {
      type: 'tool_result';
      id: string;
      name: string;
      ok: boolean;
      latencyMs: number;
      summary?: string;
      error?: { code?: string; message: string };
    }
  | { type: 'delta'; text: string }
  | { type: 'cart'; cart: CartViewJson }
  | { type: 'preview'; preview: PreviewUi }
  | { type: 'order'; order: OrderViewJson; reason: 'placed' | 'cancelled' | 'tracked' }
  | {
      type: 'done';
      conversationId: string;
      messageId: string;
      text: string;
      state: string;
      provider: 'local' | 'llm';
      model: string;
      toolCalls: number;
      latencyMs: number;
      cart: CartViewJson | null;
      preview: PreviewUi | null;
      order: OrderViewJson | null;
      needsUserResponse: boolean;
    }
  | { type: 'error'; message: string };

export interface ToolTraceEntry {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  ok: boolean;
  latencyMs: number;
  error?: { code?: string; message: string };
}

// ──────────────────────────────────────────────────────────────
// Planner state persisted on the Conversation row (context JSON)
// ──────────────────────────────────────────────────────────────

export interface PreviewSummary {
  confirmationId?: string;
  expiresAt?: string;
  total: number;
  subtotal: number;
  restaurantId: string;
  restaurantName: string;
  itemCount: number;
  etaMinutes: number;
  highValue: boolean;
  addressLabel: string;
  budgetWarning?: string;
}

export type PendingState =
  | {
      kind: 'confirm';
      confirmationId: string;
      expiresAt: string;
      preview: PreviewSummary;
    }
  | {
      kind: 'high_value';
      total: number;
      restaurantName: string;
      itemCount: number;
      budgetWarning?: string;
    }
  | {
      kind: 'clarify';
      reason: 'something_nice' | 'make_it_two_empty' | 'store_not_found' | 'generic';
      restaurantQuery?: string;
    }
  | {
      kind: 'substitute';
      dishId: string;
      dishName: string;
      restaurantId: string;
      restaurantName: string;
      quantity: number;
      price: number;
      /** Why we are proposing a substitute (missing dish, milder alternative at another restaurant, ...). */
      reason: string;
      clearCart: boolean;
    };

export interface PlannerState {
  pending: PendingState | null;
  lang: 'en' | 'hi';
  lastAddedDishId?: string;
  lastRestaurantId?: string;
  lastPreview?: PreviewSummary | null;
  lastOrderRef?: string;
  lastQuery?: string;
  turns: number;
}

export function defaultPlannerState(): PlannerState {
  return { pending: null, lang: 'en', turns: 0 };
}

// ──────────────────────────────────────────────────────────────
// Turn context
// ──────────────────────────────────────────────────────────────

export interface UserProfileLite {
  diet: Diet;
  allergens: Allergen[];
  budget: number | null;
  city: string;
  spicePreference: string | null;
}

export interface TurnContext {
  userId: string;
  token: string;
  profile: UserProfileLite;
  address: { id: string; label: string; line1: string; area: string; city: string } | null;
  memory: MemoryData | null;
  history: { role: 'user' | 'assistant'; content: string }[];
  userText: string;
  state: PlannerState;
  provider: 'local' | 'llm';
}

// ──────────────────────────────────────────────────────────────
// Loose payload shapes returned by the MCP tools
// ──────────────────────────────────────────────────────────────

export interface McpError {
  code: string;
  message: string;
  allowed?: boolean;
  details?: Record<string, unknown>;
}

export interface ToolCallResult<T = Record<string, unknown>> {
  ok: boolean;
  data: T;
  error?: McpError;
  latencyMs: number;
}

export interface McpDish {
  id: string;
  restaurantId: string;
  name: string;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  spiceLabel: string;
  allergens: Allergen[] | null;
  allergenInfoStatus: 'known' | 'unknown';
  crossContamination: Allergen[];
  price: number;
  prepMinutes: number;
  rating: number;
  available: boolean;
  category: string;
  etaMinutes: number;
  safe: boolean;
  blockedReasons: { code: string; message: string }[];
  warnings: { code: string; message: string }[];
}

export interface McpRestaurantSummary {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  rating: number;
  isOpen: boolean;
  openHours: string;
  priceBand: number;
  distanceKm: number;
  etaMinutes: number;
  priceRange: { min: number; max: number };
  vegFriendly: boolean;
  hasJainOptions: boolean;
  dishCount: number;
  matchedDishes: { id: string; name: string; price: number; vegType: string; spiceLevel: number; prepMinutes: number; etaMinutes: number; safe: boolean }[];
  topDishes: { id: string; name: string; price: number; vegType: string; spiceLevel: number; rating: number; jainFriendly: boolean }[];
}

export interface SearchRestaurantsPayload {
  ok: true;
  total: number;
  count: number;
  city: string | null;
  restaurants: McpRestaurantSummary[];
}

export interface GetMenuPayload {
  ok: true;
  restaurant: McpRestaurantSummary & { dishes?: McpDish[] };
  user_constraints: { diet: string; allergens: string[] };
  safe_dish_count: number;
  dish_count: number;
  categories: string[];
  dishes: McpDish[];
}

export type PreviewPayload = PreviewOrderResult & { ok: true };

export interface PlaceOrderPayload {
  ok: true;
  message: string;
  order: OrderViewJson;
}

export interface TrackOrderPayload {
  ok: true;
  found: boolean;
  active: boolean;
  note: string;
  order: OrderViewJson;
}

export interface CancelOrderPayload {
  ok: true;
  message: string;
  order: OrderViewJson;
}

export interface AddToCartPayload {
  ok: true;
  action: 'added' | 'updated' | 'removed' | 'noop';
  message: string;
  cart: CartViewJson;
}

export type CartPayload = CartViewJson & { ok: true };
export type { DishView };
