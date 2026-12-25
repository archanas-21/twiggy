import { z } from 'zod';

// ──────────────────────────────────────────────────────────────
// Domain enums & constants
// ──────────────────────────────────────────────────────────────

export const DIETS = ['veg', 'jain', 'eggetarian', 'nonveg'] as const;
export type Diet = (typeof DIETS)[number];

export const ALLERGENS = ['gluten', 'tree_nut', 'peanut', 'soy', 'dairy', 'egg', 'shellfish'] as const;
export type Allergen = (typeof ALLERGENS)[number];

export const VEG_TYPES = ['veg', 'egg', 'nonveg'] as const;
export type VegType = (typeof VEG_TYPES)[number];

export const ORDER_STATUSES = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ACTIVE_ORDER_STATUSES: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
];

export const CANCELLABLE_ORDER_STATUSES: OrderStatus[] = ['PLACED', 'ACCEPTED', 'PREPARING'];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PLACED: 'Order placed',
  ACCEPTED: 'Restaurant accepted',
  PREPARING: 'Preparing your food',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

/** Explicit agent workflow states (M7 / section 7 of the spec). */
export const AGENT_STATES = [
  'IDLE',
  'UNDERSTANDING_REQUEST',
  'SEARCHING',
  'CHECKING_MENU',
  'VALIDATING',
  'CART_UPDATED',
  'PREVIEW_READY',
  'AWAITING_CONFIRMATION',
  'ORDER_PLACED',
  'TRACKING',
] as const;
export type AgentState = (typeof AGENT_STATES)[number];

/** Diet rule matrix: which dish `veg_type` values each diet may receive. */
export const DIET_ALLOWED_VEG_TYPES: Record<Diet, VegType[]> = {
  veg: ['veg'],
  jain: ['veg'], // Jain additionally requires jain_friendly === true (enforced in safety engine)
  eggetarian: ['veg', 'egg'],
  nonveg: ['veg', 'egg', 'nonveg'],
};

/**
 * Every city supported as a delivery location, with its map center.
 * The first six are the official dataset cities (restaurants come from data/restaurants.json);
 * every other city gets a generated catalog at seed time (see packages/core/src/data/expand.ts).
 * Keep the web mirror in apps/web/src/lib/types.ts (CITIES) in sync with Object.keys(CITY_CENTERS).
 */
export const CITY_CENTERS: Record<string, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Pune: { lat: 18.5204, lng: 73.8567 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Agartala: { lat: 23.8315, lng: 91.2868 },
  Agra: { lat: 27.1767, lng: 78.0081 },
  Ahmedabad: { lat: 23.0225, lng: 72.5714 },
  Aizawl: { lat: 23.7271, lng: 92.7176 },
  Ajmer: { lat: 26.4499, lng: 74.6399 },
  Aligarh: { lat: 27.8974, lng: 78.088 },
  Ambala: { lat: 30.3752, lng: 76.7821 },
  Amravati: { lat: 20.9374, lng: 77.7796 },
  Amritsar: { lat: 31.634, lng: 74.8723 },
  Asansol: { lat: 23.6739, lng: 86.9524 },
  Aurangabad: { lat: 19.8762, lng: 75.3433 },
  Bareilly: { lat: 28.367, lng: 79.4304 },
  Belagavi: { lat: 15.8497, lng: 74.4977 },
  Berhampur: { lat: 19.315, lng: 84.7941 },
  Bhagalpur: { lat: 25.2425, lng: 86.9842 },
  Bhavnagar: { lat: 21.7645, lng: 72.1519 },
  Bhilai: { lat: 21.1938, lng: 81.3509 },
  Bhopal: { lat: 23.2599, lng: 77.4126 },
  Bhubaneswar: { lat: 20.2961, lng: 85.8245 },
  Bikaner: { lat: 28.0229, lng: 73.3119 },
  Bilaspur: { lat: 22.0797, lng: 82.1409 },
  Bokaro: { lat: 23.6693, lng: 86.1511 },
  Chandigarh: { lat: 30.7333, lng: 76.7794 },
  Coimbatore: { lat: 11.0168, lng: 76.9558 },
  Cuttack: { lat: 20.4625, lng: 85.8828 },
  Daman: { lat: 20.3974, lng: 72.8328 },
  Darjeeling: { lat: 27.036, lng: 88.2627 },
  Davangere: { lat: 14.4644, lng: 75.9218 },
  Dehradun: { lat: 30.3165, lng: 78.0322 },
  Dhanbad: { lat: 23.7957, lng: 86.4304 },
  Dharamshala: { lat: 32.219, lng: 76.3234 },
  Dibrugarh: { lat: 27.4728, lng: 94.912 },
  Dimapur: { lat: 25.9063, lng: 93.7276 },
  Durgapur: { lat: 23.5204, lng: 87.3119 },
  Erode: { lat: 11.341, lng: 77.7172 },
  Faridabad: { lat: 28.4089, lng: 77.3178 },
  Gandhinagar: { lat: 23.2156, lng: 72.6369 },
  Gangtok: { lat: 27.3314, lng: 88.6138 },
  Gaya: { lat: 24.7914, lng: 85.0002 },
  Ghaziabad: { lat: 28.6692, lng: 77.4538 },
  Gorakhpur: { lat: 26.7606, lng: 83.3732 },
  Guntur: { lat: 16.3067, lng: 80.4365 },
  Gurugram: { lat: 28.4595, lng: 77.0266 },
  Guwahati: { lat: 26.1445, lng: 91.7362 },
  Gwalior: { lat: 26.2183, lng: 78.1828 },
  Haldwani: { lat: 29.2183, lng: 79.513 },
  Haridwar: { lat: 29.9457, lng: 78.1642 },
  Hisar: { lat: 29.1492, lng: 75.7217 },
  Howrah: { lat: 22.5958, lng: 88.2636 },
  Hubballi: { lat: 15.3647, lng: 75.1243 },
  Imphal: { lat: 24.817, lng: 93.9368 },
  Indore: { lat: 22.7196, lng: 75.8577 },
  Itanagar: { lat: 27.0844, lng: 93.6053 },
  Jabalpur: { lat: 23.1815, lng: 79.9864 },
  Jaipur: { lat: 26.9124, lng: 75.7873 },
  Jalandhar: { lat: 31.326, lng: 75.5762 },
  Jammu: { lat: 32.7266, lng: 74.857 },
  Jamnagar: { lat: 22.4707, lng: 70.0577 },
  Jamshedpur: { lat: 22.8046, lng: 86.2029 },
  Jhansi: { lat: 25.4484, lng: 78.5685 },
  Jodhpur: { lat: 26.2389, lng: 73.0243 },
  Jorhat: { lat: 26.7509, lng: 94.2037 },
  Kannur: { lat: 11.8745, lng: 75.3704 },
  Kanpur: { lat: 26.4499, lng: 80.3319 },
  Karimnagar: { lat: 18.4386, lng: 79.1288 },
  Karnal: { lat: 29.6857, lng: 76.9905 },
  Kavaratti: { lat: 10.5669, lng: 72.6417 },
  Khammam: { lat: 17.2473, lng: 80.1514 },
  Kharagpur: { lat: 22.346, lng: 87.232 },
  Kochi: { lat: 9.9312, lng: 76.2673 },
  Kohima: { lat: 25.6751, lng: 94.1086 },
  Kolhapur: { lat: 16.705, lng: 74.2433 },
  Kolkata: { lat: 22.5726, lng: 88.3639 },
  Kollam: { lat: 8.8932, lng: 76.6141 },
  Kota: { lat: 25.2138, lng: 75.8648 },
  Kozhikode: { lat: 11.2588, lng: 75.7804 },
  Kurnool: { lat: 15.8281, lng: 78.0373 },
  Leh: { lat: 34.1526, lng: 77.5771 },
  Lucknow: { lat: 26.8467, lng: 80.9462 },
  Ludhiana: { lat: 30.901, lng: 75.8573 },
  Madurai: { lat: 9.9252, lng: 78.1198 },
  Mandi: { lat: 31.708, lng: 76.9319 },
  Mangaluru: { lat: 12.9141, lng: 74.856 },
  Margao: { lat: 15.2832, lng: 73.9862 },
  Meerut: { lat: 28.9845, lng: 77.7064 },
  Mohali: { lat: 30.7046, lng: 76.7179 },
  Moradabad: { lat: 28.8386, lng: 78.7733 },
  Muzaffarpur: { lat: 26.1225, lng: 85.3906 },
  Mysuru: { lat: 12.2958, lng: 76.6394 },
  Nagpur: { lat: 21.1458, lng: 79.0882 },
  Nanded: { lat: 19.1383, lng: 77.321 },
  Nashik: { lat: 19.9975, lng: 73.7898 },
  'Navi Mumbai': { lat: 19.033, lng: 73.0297 },
  Nellore: { lat: 14.4426, lng: 79.9865 },
  Nizamabad: { lat: 18.6725, lng: 78.0941 },
  Noida: { lat: 28.5355, lng: 77.391 },
  Panaji: { lat: 15.4909, lng: 73.8278 },
  Panipat: { lat: 29.3909, lng: 76.9635 },
  Patna: { lat: 25.5941, lng: 85.1376 },
  Patiala: { lat: 30.3398, lng: 76.3869 },
  'Port Blair': { lat: 11.6234, lng: 92.7265 },
  Prayagraj: { lat: 25.4358, lng: 81.8463 },
  Puducherry: { lat: 11.9416, lng: 79.8083 },
  Raipur: { lat: 21.2514, lng: 81.6296 },
  Rajahmundry: { lat: 17.0005, lng: 81.804 },
  Rajkot: { lat: 22.3039, lng: 70.8022 },
  Ramagundam: { lat: 18.8008, lng: 79.452 },
  Ranchi: { lat: 23.3441, lng: 85.3096 },
  Rewa: { lat: 24.5362, lng: 81.3037 },
  Rishikesh: { lat: 30.0869, lng: 78.2676 },
  Rohtak: { lat: 28.8955, lng: 76.6066 },
  Roorkee: { lat: 29.8543, lng: 77.888 },
  Rourkela: { lat: 22.2604, lng: 84.8536 },
  Sagar: { lat: 23.8388, lng: 78.7378 },
  Salem: { lat: 11.6643, lng: 78.146 },
  Sambalpur: { lat: 21.4669, lng: 83.9812 },
  Shillong: { lat: 25.5788, lng: 91.8933 },
  Shimla: { lat: 31.1048, lng: 77.1734 },
  Shivamogga: { lat: 13.9299, lng: 75.5681 },
  Silchar: { lat: 24.8333, lng: 92.7789 },
  Siliguri: { lat: 26.7271, lng: 88.3953 },
  Silvassa: { lat: 20.2738, lng: 73.009 },
  Solan: { lat: 30.9045, lng: 77.0967 },
  Solapur: { lat: 17.6599, lng: 75.9064 },
  Srinagar: { lat: 34.0837, lng: 74.7973 },
  Surat: { lat: 21.1702, lng: 72.8311 },
  Thane: { lat: 19.2183, lng: 72.9781 },
  Thiruvananthapuram: { lat: 8.5241, lng: 76.9366 },
  Thrissur: { lat: 10.5276, lng: 76.2144 },
  Thoothukudi: { lat: 8.7642, lng: 78.1348 },
  Tiruchirappalli: { lat: 10.7905, lng: 78.7047 },
  Tirunelveli: { lat: 8.7139, lng: 77.7567 },
  Tirupati: { lat: 13.6288, lng: 79.4192 },
  Udaipur: { lat: 24.5854, lng: 73.7125 },
  Udupi: { lat: 13.3409, lng: 74.7421 },
  Ujjain: { lat: 23.1765, lng: 75.7885 },
  Vadodara: { lat: 22.3072, lng: 73.1812 },
  Varanasi: { lat: 25.3176, lng: 82.9739 },
  Vellore: { lat: 12.9165, lng: 79.1325 },
  Vijayawada: { lat: 16.5062, lng: 80.648 },
  Visakhapatnam: { lat: 17.6868, lng: 83.2185 },
  Warangal: { lat: 17.9689, lng: 79.5941 },
};

export const SUPPORTED_CITIES = Object.keys(CITY_CENTERS);

/** Aliases accepted from profiles / natural language, mapped to canonical allergen keys. */
export const ALLERGEN_ALIASES: Record<string, Allergen> = {
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  moongphali: 'peanut',
  mungfali: 'peanut',
  tree_nut: 'tree_nut',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  treenut: 'tree_nut',
  treenuts: 'tree_nut',
  nut: 'tree_nut',
  nuts: 'tree_nut',
  cashew: 'tree_nut',
  cashews: 'tree_nut',
  almond: 'tree_nut',
  almonds: 'tree_nut',
  walnut: 'tree_nut',
  walnuts: 'tree_nut',
  pistachio: 'tree_nut',
  pistachios: 'tree_nut',
  gluten: 'gluten',
  wheat: 'gluten',
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  paneer: 'dairy',
  soy: 'soy',
  soya: 'soy',
  soybean: 'soy',
  soyabean: 'soy',
  egg: 'egg',
  eggs: 'egg',
  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  shrimps: 'shellfish',
  crab: 'shellfish',
  crabs: 'shellfish',
  lobster: 'shellfish',
  seafood: 'shellfish',
};

export function isAllergenKey(value: string): value is Allergen {
  return (ALLERGENS as readonly string[]).includes(value);
}

export function isDiet(value: string): value is Diet {
  return (DIETS as readonly string[]).includes(value);
}

/** Normalize one free-form allergen string to a canonical key (or null if unknown). */
export function normalizeAllergen(input: string): Allergen | null {
  const key = input.trim().toLowerCase().replace(/[-]/g, '_');
  if (isAllergenKey(key)) return key;
  return ALLERGEN_ALIASES[key] ?? null;
}

/** Normalize an arbitrary list; returns canonical unique keys. */
export function normalizeAllergens(list: unknown): Allergen[] {
  if (!Array.isArray(list)) return [];
  const out = new Set<Allergen>();
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const n = normalizeAllergen(item);
    if (n) out.add(n);
  }
  return [...out];
}

// ──────────────────────────────────────────────────────────────
// Structured error codes (centralized)
// ──────────────────────────────────────────────────────────────

export const ERROR_CODES = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  EMAIL_TAKEN: 'EMAIL_TAKEN',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  RESTAURANT_CLOSED: 'RESTAURANT_CLOSED',
  DISH_UNAVAILABLE: 'DISH_UNAVAILABLE',
  DIET_CONFLICT: 'DIET_CONFLICT',
  JAIN_CONFLICT: 'JAIN_CONFLICT',
  ALLERGEN_CONFLICT: 'ALLERGEN_CONFLICT',
  ALLERGEN_UNCERTAIN: 'ALLERGEN_UNCERTAIN',
  ALLERGEN_CROSS_CONTAMINATION: 'ALLERGEN_CROSS_CONTAMINATION',
  BUDGET_EXCEEDED: 'BUDGET_EXCEEDED',
  DELIVERY_UNAVAILABLE: 'DELIVERY_UNAVAILABLE',
  QTY_LIMIT_EXCEEDED: 'QTY_LIMIT_EXCEEDED',
  CART_EMPTY: 'CART_EMPTY',
  CART_RESTAURANT_CONFLICT: 'CART_RESTAURANT_CONFLICT',
  CONFIRMATION_REQUIRED: 'CONFIRMATION_REQUIRED',
  CONFIRMATION_INVALID: 'CONFIRMATION_INVALID',
  CONFIRMATION_EXPIRED: 'CONFIRMATION_EXPIRED',
  CONFIRMATION_USED: 'CONFIRMATION_USED',
  CONFIRMATION_INVALIDATED: 'CONFIRMATION_INVALIDATED',
  CONFIRMATION_MISMATCH: 'CONFIRMATION_MISMATCH',
  HIGH_VALUE_CONFIRMATION_REQUIRED: 'HIGH_VALUE_CONFIRMATION_REQUIRED',
  ORDER_NOT_CANCELLABLE: 'ORDER_NOT_CANCELLABLE',
  INVALID_ORDER_STATE: 'INVALID_ORDER_STATE',
  RATE_LIMITED: 'RATE_LIMITED',
  EVAL_TOKEN_DISABLED: 'EVAL_TOKEN_DISABLED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;
export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export interface SafetyErrorShape {
  code: ErrorCode;
  message: string;
  allowed: false;
  details?: Record<string, unknown>;
}

export interface SafetyCheckResult {
  allowed: boolean;
  code?: ErrorCode;
  message?: string;
  details?: Record<string, unknown>;
}

/** Orders whose total exceeds this value need an additional explicit confirmation. */
export const HIGH_VALUE_THRESHOLD_INR = 2000;

// ──────────────────────────────────────────────────────────────
// Zod schemas shared by REST API, MCP tools and the agent
// ──────────────────────────────────────────────────────────────

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Invalid email address');

export const passwordSchema = z.string().min(8, 'Password must be at least 8 characters').max(128);

export const dietSchema = z.enum(DIETS);

export const allergensInputSchema = z
  .array(z.string())
  .max(20)
  .transform((list) => normalizeAllergens(list));

export const signupSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  name: z.string().trim().min(1).max(80),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

export const profileUpdateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  diet: dietSchema.optional(),
  allergens: allergensInputSchema.optional(),
  budget: z.number().min(50).max(100000).nullable().optional(),
  city: z.string().trim().min(1).max(60).optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  spicePreference: z.enum(['mild', 'medium', 'spicy']).nullable().optional(),
});

export const addressInputSchema = z.object({
  label: z.string().trim().min(1).max(30).default('Home'),
  line1: z.string().trim().min(3).max(160),
  area: z.string().trim().min(2).max(80),
  city: z.string().trim().min(2).max(60),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  instructions: z.string().trim().max(200).nullable().optional(),
  isDefault: z.boolean().optional(),
});

/** POST /api/eval/token request body (spec M1). */
export const evalTokenSchema = z.object({
  diet: z.string().default('veg'),
  allergens: z.array(z.string()).max(20).default([]),
  city: z.string().default('Bengaluru'),
  budget: z.number().min(1).max(100000).optional(),
});

export const cartAddSchema = z.object({
  dishId: z.string().min(1),
  quantity: z.number().int().min(1).max(50).default(1),
});

export const cartUpdateSchema = z.object({
  quantity: z.number().int().min(0).max(50),
});

export const previewOrderSchema = z.object({
  addressId: z.string().min(1).optional(),
  budget: z.number().min(1).max(100000).optional(),
  highValueConfirmation: z.boolean().default(false),
});

export const placeOrderSchema = z.object({
  confirmationId: z.string().min(10).max(200),
});

export const cancelOrderSchema = z.object({
  reason: z.string().trim().max(300).optional(),
});

export const chatRequestSchema = z.object({
  conversationId: z.string().min(1).optional(),
  message: z.string().trim().min(1).max(2000),
});

// ──────────────────────────────────────────────────────────────
// Formatting helpers
// ──────────────────────────────────────────────────────────────

export function formatINR(value: number | string, opts: { paise?: boolean } = {}): string {
  const n = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(n)) return '₹0';
  const hasPaise = Math.abs(n - Math.round(n)) > 0.004;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: hasPaise || opts.paise ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(n);
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
