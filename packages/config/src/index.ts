import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

// Always load the monorepo-root .env no matter which workspace the process runs from.
const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');
dotenv.config({ path: path.join(repoRoot, '.env'), quiet: true });

const envSchema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  MCP_PORT: z.coerce.number().int().positive().default(4001),
  GENIE_PORT: z.coerce.number().int().positive().default(4002),
  DATABASE_URL: z.string().default('file:./dev.db'),
  JWT_SECRET: z.string().min(16).default('twiggy-dev-secret-do-not-use-in-production'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  API_BASE_URL: z.string().default('http://localhost:4000'),
  MCP_BASE_URL: z.string().default('http://localhost:4001'),
  GENIE_BASE_URL: z.string().default('http://localhost:4002'),
  FRONTEND_URL: z.string().default('http://localhost:3000'),
  AI_API_KEY: z.string().optional().default(''),
  AI_BASE_URL: z.string().default('https://generativelanguage.googleapis.com/v1beta/openai/'),
  AI_MODEL: z.string().default('gemini-2.5-flash'),
  GENIE_PROVIDER: z.enum(['auto', 'llm', 'local']).default('auto'),
  SIM_ENABLED: z.string().default('true'),
  ORDER_SIM_TICK_MS: z.coerce.number().int().min(100).default(2000),
  ORDER_SIM_SPEEDUP: z.coerce.number().min(1).default(30),
  DELIVERY_FEE: z.string().default('25'),
  PACKAGING_FEE: z.string().default('10'),
  TAX_RATE: z.string().default('0.05'),
  TRAVEL_SPEED_KMH: z.coerce.number().positive().default(20),
  DISPATCH_BUFFER_MINUTES: z.coerce.number().int().min(0).default(3),
  MAX_DELIVERY_RADIUS_KM: z.coerce.number().positive().default(25),
  HIGH_VALUE_THRESHOLD: z.coerce.number().positive().default(2000),
  CONFIRMATION_TTL_SECONDS: z.coerce.number().int().positive().default(300),
  MAX_QTY_PER_ITEM: z.coerce.number().int().positive().default(20),
  ADMIN_EMAIL: z.string().default('admin@twiggy.app'),
  ADMIN_PASSWORD: z.string().default('admin12345'),
  CORS_ORIGINS: z.string().optional().default(''),
  AUTH_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(0).default(20),
  EVAL_TOKEN_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(0).default(120),
  EVAL_TOKEN_ENABLED: z.string().default('true'),
  EVAL_TOKEN_KEY: z.string().optional().default(''),
});

export interface AppConfig {
  nodeEnv: string;
  isProduction: boolean;
  isTest: boolean;
  port: number;
  mcpPort: number;
  geniePort: number;
  databaseUrl: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  apiBaseUrl: string;
  mcpBaseUrl: string;
  genieBaseUrl: string;
  frontendUrl: string;
  aiApiKey: string;
  aiBaseUrl: string;
  aiModel: string;
  genieProvider: 'auto' | 'llm' | 'local';
  simEnabled: boolean;
  orderSimTickMs: number;
  orderSimSpeedup: number;
  deliveryFee: string;
  packagingFee: string;
  taxRate: string;
  travelSpeedKmh: number;
  dispatchBufferMinutes: number;
  maxDeliveryRadiusKm: number;
  highValueThreshold: number;
  confirmationTtlSeconds: number;
  maxQtyPerItem: number;
  adminEmail: string;
  adminPassword: string;
  corsOrigins: string[];
  authRateLimitPerMinute: number;
  evalTokenRateLimitPerMinute: number;
  evalTokenEnabled: boolean;
  evalTokenKey: string;
}

let cached: AppConfig | null = null;

/** Accepts a bare host (e.g. Render's fromService "twiggy-api.onrender.com") and normalizes it to https. */
function normalizeUrl(raw: string | undefined, fallback: string): string {
  const v = (raw ?? '').trim();
  if (!v) return fallback;
  return (/^https?:\/\//i.test(v) ? v : `https://${v}`).replace(/\/+$/, '');
}

/** PaaS platforms inject a single PORT; in production fall back to it when the service-specific port is unset. */
function servicePort(explicitEnv: string | undefined, explicit: number, shared: number, isProduction: boolean): number {
  return explicitEnv || !isProduction ? explicit : shared;
}

export function loadConfig(force = false): AppConfig {
  if (cached && !force) return cached;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  const e = parsed.data;
  const cfg: AppConfig = {
    nodeEnv: e.NODE_ENV,
    isProduction: e.NODE_ENV === 'production',
    isTest: e.NODE_ENV === 'test',
    port: e.PORT,
    mcpPort: servicePort(process.env.MCP_PORT, e.MCP_PORT, e.PORT, e.NODE_ENV === 'production'),
    geniePort: servicePort(process.env.GENIE_PORT, e.GENIE_PORT, e.PORT, e.NODE_ENV === 'production'),
    databaseUrl: e.DATABASE_URL,
    jwtSecret: e.JWT_SECRET,
    jwtExpiresIn: e.JWT_EXPIRES_IN,
    apiBaseUrl: normalizeUrl(e.API_BASE_URL, 'http://localhost:4000'),
    mcpBaseUrl: normalizeUrl(e.MCP_BASE_URL, 'http://localhost:4001'),
    genieBaseUrl: normalizeUrl(e.GENIE_BASE_URL, 'http://localhost:4002'),
    frontendUrl: normalizeUrl(e.FRONTEND_URL, 'http://localhost:3000'),
    aiApiKey: e.AI_API_KEY,
    aiBaseUrl: e.AI_BASE_URL,
    aiModel: e.AI_MODEL,
    genieProvider: e.GENIE_PROVIDER,
    simEnabled: e.SIM_ENABLED !== 'false' && e.SIM_ENABLED !== '0',
    orderSimTickMs: e.ORDER_SIM_TICK_MS,
    orderSimSpeedup: e.ORDER_SIM_SPEEDUP,
    deliveryFee: e.DELIVERY_FEE,
    packagingFee: e.PACKAGING_FEE,
    taxRate: e.TAX_RATE,
    travelSpeedKmh: e.TRAVEL_SPEED_KMH,
    dispatchBufferMinutes: e.DISPATCH_BUFFER_MINUTES,
    maxDeliveryRadiusKm: e.MAX_DELIVERY_RADIUS_KM,
    highValueThreshold: e.HIGH_VALUE_THRESHOLD,
    confirmationTtlSeconds: e.CONFIRMATION_TTL_SECONDS,
    maxQtyPerItem: e.MAX_QTY_PER_ITEM,
    adminEmail: e.ADMIN_EMAIL,
    adminPassword: e.ADMIN_PASSWORD,
    corsOrigins: e.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
    authRateLimitPerMinute: e.AUTH_RATE_LIMIT_PER_MINUTE,
    evalTokenRateLimitPerMinute: e.EVAL_TOKEN_RATE_LIMIT_PER_MINUTE,
    evalTokenEnabled: e.EVAL_TOKEN_ENABLED !== 'false' && e.EVAL_TOKEN_ENABLED !== '0',
    evalTokenKey: e.EVAL_TOKEN_KEY,
  };
  if (cfg.isProduction && cfg.jwtSecret.startsWith('twiggy-dev-secret')) {
    throw new Error('JWT_SECRET must be configured in production');
  }
  cached = cfg;
  return cfg;
}

/** Eager snapshot for convenience; call loadConfig(true) after mutating process.env in tests. */
export const config: AppConfig = new Proxy({} as AppConfig, {
  get(_t, prop) {
    return (loadConfig() as unknown as Record<string | symbol, unknown>)[prop];
  },
});

/** Origins allowed to call the API / Genie / MCP from a browser: FRONTEND_URL plus CORS_ORIGINS (comma list). */
export function allowedCorsOrigins(): string[] {
  const cfg = loadConfig();
  const list = new Set<string>();
  const add = (o?: string) => {
    const t = o?.trim().replace(/\/+$/, '');
    if (t) list.add(t);
  };
  add(cfg.frontendUrl);
  for (const o of cfg.corsOrigins) add(o);
  if (!cfg.isProduction) {
    add('http://localhost:3000');
    add('http://127.0.0.1:3000');
  }
  return [...list];
}

/** Non-browser callers (no Origin header) are always allowed; browsers must match the allowlist. */
export function isAllowedCorsOrigin(origin: string | undefined | null): boolean {
  if (!origin) return true;
  return allowedCorsOrigins().includes(origin.trim().replace(/\/+$/, ''));
}

export const REPO_ROOT = repoRoot;
export { repoRoot };
