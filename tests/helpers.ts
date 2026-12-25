import type { FastifyInstance } from 'fastify';
import { buildApp } from '../apps/api/src/app';

export type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

export interface ApiRes<T = any> {
  status: number;
  body: T;
  raw: string;
}

export interface TestServer {
  app: FastifyInstance;
  baseUrl: string;
  close: () => Promise<void>;
}

/**
 * Boot the real Fastify API on an ephemeral localhost port and talk to it over HTTP.
 * (Fastify's in-process `inject` relies on light-my-request, which cannot be loaded in this
 * Node runtime, and real sockets exercise the same code path as production anyway.)
 */
export async function startApiServer(): Promise<TestServer> {
  const app = await buildApp({ logger: false });
  const baseUrl = await app.listen({ port: 0, host: '127.0.0.1' });
  return { app, baseUrl, close: () => app.close() };
}

export async function call<T = any>(
  server: TestServer | string,
  method: Method,
  url: string,
  opts: { token?: string; body?: unknown } = {},
): Promise<ApiRes<T>> {
  const base = typeof server === 'string' ? server : server.baseUrl;
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${base}${url}`, {
    method,
    headers,
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
  const raw = await res.text();
  let parsed: any = raw;
  try {
    parsed = raw.length > 0 ? JSON.parse(raw) : null;
  } catch {
    // non-JSON body (e.g. empty)
  }
  return { status: res.status, body: parsed as T, raw };
}

export interface EvalProfile {
  diet?: string;
  allergens?: string[];
  city?: string;
  budget?: number;
}

export interface EvalUser {
  token: string;
  userId: string;
  profile: { diet: string; allergens: string[]; city: string; budget: number | null };
  address: { id: string; label: string; line1: string; area: string; city: string };
}

/** Create a fresh eval user with its own profile + default address and return the JWT. */
export async function evalUser(server: TestServer | string, profile: EvalProfile = {}): Promise<EvalUser> {
  const res = await call(server, 'POST', '/api/eval/token', {
    body: { diet: 'veg', allergens: [], city: 'Bengaluru', ...profile },
  });
  if (res.status !== 201) throw new Error(`eval/token failed: ${res.status} ${res.raw}`);
  return res.body as EvalUser;
}

export async function listDishes(
  server: TestServer | string,
  token: string,
  query: Record<string, string | number | boolean> = {},
): Promise<any[]> {
  const qs = new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)])).toString();
  const res = await call(server, 'GET', `/api/dishes${qs ? `?${qs}` : ''}`, { token });
  if (res.status !== 200) throw new Error(`GET /api/dishes failed: ${res.status} ${res.raw}`);
  return res.body.items as any[];
}

export async function addToCart(
  server: TestServer | string,
  token: string,
  dishId: string,
  quantity = 1,
  extra: Record<string, unknown> = {},
): Promise<ApiRes> {
  return call(server, 'POST', '/api/cart/items', { token, body: { dishId, quantity, ...extra } });
}

export async function previewOrder(
  server: TestServer | string,
  token: string,
  body: Record<string, unknown> = {},
): Promise<ApiRes> {
  return call(server, 'POST', '/api/orders/preview', { token, body });
}

export async function placeOrder(server: TestServer | string, token: string, confirmationId: string): Promise<ApiRes> {
  return call(server, 'POST', '/api/orders', { token, body: { confirmationId } });
}

export async function getCart(server: TestServer | string, token: string): Promise<any> {
  const res = await call(server, 'GET', '/api/cart', { token });
  if (res.status !== 200) throw new Error(`GET /api/cart failed: ${res.status} ${res.raw}`);
  return res.body;
}

export interface GenieEvent {
  type: string;
  [k: string]: any;
}

export interface ChatResult {
  status: number;
  events: GenieEvent[];
  done: GenieEvent | null;
  text: string;
  conversationId: string;
  raw: string;
}

/** Parse `event:`/`data:` SSE blocks written by the Genie chat endpoint. */
export function parseGenieSse(raw: string): GenieEvent[] {
  const events: GenieEvent[] = [];
  for (const block of raw.split('\n\n')) {
    const dataLine = block.split('\n').find((l) => l.startsWith('data: '));
    if (!dataLine) continue;
    try {
      events.push(JSON.parse(dataLine.slice(6)) as GenieEvent);
    } catch {
      // ignore malformed block
    }
  }
  return events;
}

export async function chatTurn(
  genieBaseUrl: string,
  token: string,
  message: string,
  conversationId?: string,
): Promise<ChatResult> {
  const res = await fetch(`${genieBaseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ message, ...(conversationId ? { conversationId } : {}) }),
  });
  const raw = await res.text();
  const events = parseGenieSse(raw);
  const done = events.find((e) => e.type === 'done') ?? null;
  return {
    status: res.status,
    events,
    done,
    text: String(done?.text ?? ''),
    conversationId: String(done?.conversationId ?? conversationId ?? ''),
    raw,
  };
}
