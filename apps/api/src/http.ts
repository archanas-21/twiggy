import type { FastifyRequest } from 'fastify';
import type { ZodType } from 'zod';
import { AppError, extractBearerToken, verifyToken, type AuthUser } from '@twiggy/core';

declare module 'fastify' {
  interface FastifyRequest {
    user?: AuthUser;
  }
}

/** Parse a request body with a Zod schema, converting failures into structured 400 errors. */
export function parseWith<T>(schema: ZodType<T>, data: unknown, what = 'request'): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issues = result.error.issues.map((i) => ({ path: i.path.join('.') || '(root)', message: i.message }));
    const first = issues[0];
    throw new AppError('VALIDATION_ERROR', `${first ? `${first.path}: ${first.message}` : `Invalid ${what}`}`, 400, { issues });
  }
  return result.data;
}

/** Verify the Bearer token on a request and attach `request.user`. Throws 401 AppError otherwise. */
export async function authenticate(request: FastifyRequest): Promise<AuthUser> {
  const token = extractBearerToken(request.headers.authorization);
  if (!token) {
    throw new AppError('UNAUTHORIZED', 'Missing Authorization: Bearer <token> header.', 401);
  }
  const user = await verifyToken(token);
  request.user = user;
  return user;
}

/** Fastify preHandler enforcing authentication. */
export async function requireAuth(request: FastifyRequest): Promise<void> {
  await authenticate(request);
}

/** Fastify preHandler enforcing authentication + ADMIN role (checked against verified JWT claims). */
export async function requireAdmin(request: FastifyRequest): Promise<void> {
  const user = await authenticate(request);
  if (user.role !== 'ADMIN') {
    throw new AppError('FORBIDDEN', 'Admin access is required for this resource.', 403);
  }
}

export function userId(request: FastifyRequest): string {
  if (!request.user) throw new AppError('UNAUTHORIZED', 'Authentication required.', 401);
  return request.user.id;
}

// Query-string coercion helpers (Fastify delivers strings).
export function qBool(value: unknown): boolean | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  const v = String(value).toLowerCase();
  if (['true', '1', 'yes'].includes(v)) return true;
  if (['false', '0', 'no'].includes(v)) return false;
  return undefined;
}

export function qNum(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

export function qStr(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  const s = String(value).trim();
  return s.length > 0 ? s : undefined;
}

/** SSE helper: write one named event to a raw response. */
export function writeSse(res: import('node:http').ServerResponse, event: string, data: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}
