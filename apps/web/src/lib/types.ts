import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function inr(value: number | string | null | undefined): string {
  const n = typeof value === 'string' ? Number(value) : (value ?? 0);
  if (!Number.isFinite(n)) return '₹0';
  const hasPaise = Math.abs(n - Math.round(n)) > 0.004;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(n);
}

export function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  const diff = Math.max(0, Date.now() - then);
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatTime(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}

export interface ApiErrorShape {
  code: string;
  message: string;
  allowed?: boolean;
  details?: Record<string, unknown>;
  issues?: { path: string; message: string }[];
}

export class ApiError extends Error {
  code: string;
  status: number;
  details?: Record<string, unknown>;
  issues?: { path: string; message: string }[];
  constructor(status: number, error: ApiErrorShape) {
    super(error.message || `Request failed (${status})`);
    this.name = 'ApiError';
    this.status = status;
    this.code = error.code || 'UNKNOWN';
    this.details = error.details;
    this.issues = error.issues;
  }
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return 'Something went wrong. Please try again.';
}

// ── Auth / profile ─────────────────────────────────────────────
export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';
export type Allergen = 'gluten' | 'tree_nut' | 'peanut' | 'soy' | 'dairy' | 'egg' | 'shellfish';

export const DIETS: { value: Diet; label: string; hint: string }[] = [
  { value: 'veg', label: 'Vegetarian', hint: 'Only pure-veg dishes' },
  { value: 'jain', label: 'Jain', hint: 'Veg + Jain-friendly dishes only' },
  { value: 'eggetarian', label: 'Eggetarian', hint: 'Veg and egg dishes' },
  { value: 'nonveg', label: 'Non-vegetarian', hint: 'Everything, still checked for allergens' },
];

export const ALLERGENS: { value: Allergen; label: string }[] = [
  { value: 'peanut', label: 'Peanut' },
  { value: 'tree_nut', label: 'Tree nuts' },
  { value: 'dairy', label: 'Dairy' },
  { value: 'gluten', label: 'Gluten' },
  { value: 'soy', label: 'Soy' },
  { value: 'egg', label: 'Egg' },
  { value: 'shellfish', label: 'Shellfish' },
];

/** Delivery cities across India — mirror of CITY_CENTERS in packages/shared/src/index.ts (keep in sync). */
export const CITIES = [
  'Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai', 'Agartala', 'Agra', 'Ahmedabad', 'Aizawl',
  'Ajmer', 'Aligarh', 'Ambala', 'Amravati', 'Amritsar', 'Asansol', 'Aurangabad', 'Bareilly', 'Belagavi', 'Berhampur',
  'Bhagalpur', 'Bhavnagar', 'Bhilai', 'Bhopal', 'Bhubaneswar', 'Bikaner', 'Bilaspur', 'Bokaro', 'Chandigarh', 'Coimbatore',
  'Cuttack', 'Daman', 'Darjeeling', 'Davangere', 'Dehradun', 'Dhanbad', 'Dharamshala', 'Dibrugarh', 'Dimapur', 'Durgapur',
  'Erode', 'Faridabad', 'Gandhinagar', 'Gangtok', 'Gaya', 'Ghaziabad', 'Gorakhpur', 'Guntur', 'Gurugram', 'Guwahati',
  'Gwalior', 'Haldwani', 'Haridwar', 'Hisar', 'Howrah', 'Hubballi', 'Imphal', 'Indore', 'Itanagar', 'Jabalpur',
  'Jaipur', 'Jalandhar', 'Jammu', 'Jamnagar', 'Jamshedpur', 'Jhansi', 'Jodhpur', 'Jorhat', 'Kannur', 'Kanpur',
  'Karimnagar', 'Karnal', 'Kavaratti', 'Khammam', 'Kharagpur', 'Kochi', 'Kohima', 'Kolhapur', 'Kolkata', 'Kollam',
  'Kota', 'Kozhikode', 'Kurnool', 'Leh', 'Lucknow', 'Ludhiana', 'Madurai', 'Mandi', 'Mangaluru', 'Margao',
  'Meerut', 'Mohali', 'Moradabad', 'Muzaffarpur', 'Mysuru', 'Nagpur', 'Nanded', 'Nashik', 'Navi Mumbai', 'Nellore',
  'Nizamabad', 'Noida', 'Panaji', 'Panipat', 'Patna', 'Patiala', 'Port Blair', 'Prayagraj', 'Puducherry', 'Raipur',
  'Rajahmundry', 'Rajkot', 'Ramagundam', 'Ranchi', 'Rewa', 'Rishikesh', 'Rohtak', 'Roorkee', 'Rourkela', 'Sagar',
  'Salem', 'Sambalpur', 'Shillong', 'Shimla', 'Shivamogga', 'Silchar', 'Siliguri', 'Silvassa', 'Solan', 'Solapur',
  'Srinagar', 'Surat', 'Thane', 'Thiruvananthapuram', 'Thrissur', 'Thoothukudi', 'Tiruchirappalli', 'Tirunelveli', 'Tirupati', 'Udaipur',
  'Udupi', 'Ujjain', 'Vadodara', 'Varanasi', 'Vellore', 'Vijayawada', 'Visakhapatnam', 'Warangal',
];

export function dietLabel(d: string): string {
  return DIETS.find((x) => x.value === d)?.label ?? d;
}

export function allergenLabel(a: string): string {
  return ALLERGENS.find((x) => x.value === a)?.label ?? a.replace(/_/g, ' ');
}

export interface Address {
  id: string;
  label: string;
  line1: string;
  area: string;
  city: string;
  lat: number;
  lng: number;
  instructions: string | null;
  isDefault: boolean;
}

export interface MeView {
  id: string;
  email: string;
  name: string;
  role: 'CUSTOMER' | 'ADMIN';
  isEval: boolean;
  createdAt: string;
  profile: {
    diet: Diet;
    allergens: Allergen[];
    budget: number | null;
    city: string;
    phone: string | null;
    spicePreference: string | null;
  };
  addresses: Address[];
  stats: { orderCount: number; hasMemory: boolean };
}

// ── Restaurants / dishes ───────────────────────────────────────
export interface DishView {
  id: string;
  restaurantId: string;
  name: string;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  spiceLabel: string;
  allergens: string[] | null;
  allergenInfoStatus: 'known' | 'unknown';
  crossContamination: string[];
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

export interface DishListItem extends DishView {
  restaurant: {
    id: string;
    name: string;
    cuisine: string;
    city: string;
    rating: number;
    isOpen: boolean;
    distanceKm: number;
    etaMinutes: number;
  };
}

export interface RestaurantSummary {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  rating: number;
  isOpen: boolean;
  openHours: string;
  priceBand: number;
  lat: number | null;
  lng: number | null;
  distanceKm: number;
  etaMinutes: number;
  travelMinutes: number;
  prepEstimateMinutes: number;
  priceRange: { min: number; max: number };
  vegFriendly: boolean;
  hasJainOptions: boolean;
  dishCount: number;
  matchedDishes?: {
    id: string;
    name: string;
    price: number;
    vegType: string;
    spiceLevel: number;
    prepMinutes: number;
    etaMinutes: number;
    safe: boolean;
  }[];
  topDishes?: {
    id: string;
    name: string;
    price: number;
    vegType: string;
    spiceLevel: number;
    rating: number;
    jainFriendly: boolean;
  }[];
}

export interface RestaurantListResponse {
  total: number;
  limit: number;
  offset: number;
  city: string | null;
  filters: Record<string, unknown>;
  etaFormula: string;
  items: RestaurantSummary[];
}

export interface MenuResponse {
  restaurant: RestaurantSummary;
  userConstraints: { diet: string; allergens: string[]; note: string };
  safeDishCount: number;
  dishCount: number;
  categories: string[];
  dishes: DishView[];
}

// ── Cart ───────────────────────────────────────────────────────
export interface Totals {
  subtotal: number;
  deliveryFee: number;
  packagingFee: number;
  tax: number;
  total: number;
}

export interface CartItemView {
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

export interface CartView {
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
  items: CartItemView[];
  itemCount: number;
  totals: Totals;
  etaMinutes: number | null;
  distanceKm: number | null;
  address: Address | null;
  profile: { diet: string; allergens: string[]; budget: number | null; city: string };
  warnings: { code: string; message: string }[];
}

// ── Orders ─────────────────────────────────────────────────────
export interface OrderTimelineStep {
  status: string;
  label: string;
  at: string | null;
  done: boolean;
  current: boolean;
}

export interface OrderView {
  id: string;
  orderNumber: string;
  status: string;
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
  totals: Totals;
  address: { label: string; line: string; city: string; lat: number; lng: number };
  timeline: OrderTimelineStep[];
  canCancel: boolean;
  canReorder: boolean;
  isActive: boolean;
}

export interface OrdersResponse {
  active: OrderView[];
  past: OrderView[];
  orders: OrderView[];
}

export interface PreviewResponse {
  requires_extra_confirmation: boolean;
  high_value: boolean;
  high_value_threshold: number;
  confirmation_id?: string;
  expires_at?: string;
  expires_in_seconds?: number;
  single_use: boolean;
  restaurant: { id: string; name: string; city: string; cuisine: string; isOpen: boolean };
  items: { dishId: string; name: string; vegType: string; quantity: number; unitPrice: number; lineTotal: number }[];
  item_count: number;
  totals: Totals;
  eta_minutes: number;
  distance_km: number;
  address: Address;
  budget: { requested: number | null; profile_default: number | null; within_budget: boolean | null };
  user_constraints: { diet: string; allergens: string[] };
  message: string;
}

export interface MemoryData {
  orderCount: number;
  lastOrderAt: string | null;
  lastOrderId: string | null;
  lastOrderNumber: string | null;
  lastRestaurantId: string | null;
  lastRestaurantName: string | null;
  lastOrderItems: { name: string; quantity: number }[];
  favoriteRestaurants: { restaurantId: string; name: string; cuisine: string; count: number }[];
  favoriteCuisines: { cuisine: string; count: number }[];
  favoriteDishes: { name: string; count: number; restaurantName: string }[];
  avgOrderTotal: number;
  lastOrderTotal: number | null;
  updatedAt: string;
}

export interface MemoryResponse {
  enabled: boolean;
  data: Partial<MemoryData> | null;
  updatedAt?: string | null;
}

// ── Genie chat ─────────────────────────────────────────────────
export interface PreviewUi {
  restaurant: { id: string; name: string; city: string; cuisine: string };
  items: { dishId: string; name: string; quantity: number; unitPrice: number; lineTotal: number }[];
  totals: Totals;
  etaMinutes: number;
  address: { label: string; line1: string; area: string; city: string };
  requiresExtraConfirmation: boolean;
  expiresAt?: string;
  highValueThreshold: number;
}

export interface ToolTrace {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  ok?: boolean;
  latencyMs?: number;
  summary?: string;
  error?: { code?: string; message: string };
}

export type GenieEvent =
  | { type: 'meta'; conversationId: string; provider: 'local' | 'llm'; model: string }
  | { type: 'state'; state: string }
  | { type: 'tool_call'; id: string; name: string; arguments: Record<string, unknown> }
  | { type: 'tool_result'; id: string; name: string; ok: boolean; latencyMs: number; summary?: string; error?: { code?: string; message: string } }
  | { type: 'delta'; text: string }
  | { type: 'cart'; cart: CartView }
  | { type: 'preview'; preview: PreviewUi }
  | { type: 'order'; order: OrderView; reason: 'placed' | 'cancelled' | 'tracked' }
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
      cart: CartView | null;
      preview: PreviewUi | null;
      order: OrderView | null;
      needsUserResponse: boolean;
    }
  | { type: 'error'; message: string };

export interface ConversationSummary {
  id: string;
  title: string;
  state: string;
  activeOrderId: string | null;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  toolTrace: ToolTrace[];
  meta: {
    cart?: CartView | null;
    preview?: PreviewUi | null;
    order?: OrderView | null;
    agentState?: string;
  };
  createdAt: string;
}

export interface ConversationDetail {
  id: string;
  title: string;
  state: string;
  activeOrderId: string | null;
  pending: unknown;
  createdAt: string;
  updatedAt: string;
  messages: ConversationMessage[];
}

export interface ChatMessageView {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  toolTrace: ToolTrace[];
  state?: string;
  preview?: PreviewUi | null;
  order?: OrderView | null;
  cart?: CartView | null;
  provider?: string;
  model?: string;
  latencyMs?: number;
  needsUserResponse?: boolean;
  streaming?: boolean;
  error?: string;
}

export interface ProviderInfo {
  configured: string;
  active: 'local' | 'llm';
  llmConfigured: boolean;
  model: string;
  llm: { baseUrl: string; model: string; configured: boolean };
}

export const AGENT_STATE_LABELS: Record<string, string> = {
  IDLE: 'Ready',
  UNDERSTANDING_REQUEST: 'Needs a bit more info',
  SEARCHING: 'Searching',
  CHECKING_MENU: 'Checking menu',
  VALIDATING: 'Validating safety',
  CART_UPDATED: 'Cart updated',
  PREVIEW_READY: 'Preview ready',
  AWAITING_CONFIRMATION: 'Awaiting your confirmation',
  ORDER_PLACED: 'Order placed',
  TRACKING: 'Tracking order',
};
