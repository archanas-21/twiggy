import bcrypt from 'bcryptjs';
import { SignJWT, jwtVerify, errors as joseErrors } from 'jose';
import { config } from '@twiggy/config';
import { AppError } from './errors';

export interface AuthUser {
  id: string;
  email: string;
  role: 'CUSTOMER' | 'ADMIN';
  isEval: boolean;
}

const BCRYPT_ROUNDS = 10;

const secretKey = () => new TextEncoder().encode(config.jwtSecret);

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function signToken(user: AuthUser, expiresIn?: string): Promise<string> {
  return new SignJWT({ role: user.role, email: user.email, isEval: user.isEval })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(expiresIn ?? config.jwtExpiresIn)
    .sign(secretKey());
}

export async function verifyToken(token: string): Promise<AuthUser> {
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ['HS256'] });
    if (!payload.sub) throw new AppError('UNAUTHORIZED', 'Invalid authentication token', 401);
    // Stream tickets are scoped to one order stream; they are never valid API bearer tokens.
    if (payload.purpose !== undefined) throw new AppError('UNAUTHORIZED', 'Invalid authentication token', 401);
    return {
      id: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : '',
      role: payload.role === 'ADMIN' ? 'ADMIN' : 'CUSTOMER',
      isEval: Boolean(payload.isEval),
    };
  } catch (e) {
    if (e instanceof AppError) throw e;
    if (e instanceof joseErrors.JWTExpired) {
      throw new AppError('UNAUTHORIZED', 'Your session token has expired. Please sign in again.', 401);
    }
    throw new AppError('UNAUTHORIZED', 'Invalid authentication token', 401);
  }
}

export const STREAM_TICKET_TTL_SECONDS = 120;

/** Short-lived, single-purpose token for the order SSE stream (so the long-lived JWT never appears in a URL). */
export async function signStreamTicket(user: AuthUser, orderId: string, expiresInSeconds = STREAM_TICKET_TTL_SECONDS): Promise<string> {
  return new SignJWT({ role: user.role, email: user.email, isEval: user.isEval, purpose: 'order-stream', orderId })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${expiresInSeconds}s`)
    .sign(secretKey());
}

export async function verifyStreamTicket(ticket: string, orderId: string): Promise<AuthUser> {
  try {
    const { payload } = await jwtVerify(ticket, secretKey(), { algorithms: ['HS256'] });
    if (!payload.sub || payload.purpose !== 'order-stream' || payload.orderId !== orderId) {
      throw new AppError('UNAUTHORIZED', 'Invalid stream ticket', 401);
    }
    return {
      id: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : '',
      role: payload.role === 'ADMIN' ? 'ADMIN' : 'CUSTOMER',
      isEval: Boolean(payload.isEval),
    };
  } catch (e) {
    if (e instanceof AppError) throw e;
    if (e instanceof joseErrors.JWTExpired) {
      throw new AppError('UNAUTHORIZED', 'Stream ticket expired. Request a fresh one and reconnect.', 401);
    }
    throw new AppError('UNAUTHORIZED', 'Invalid stream ticket', 401);
  }
}

/** Parse an `Authorization: Bearer <token>` header. */
export function extractBearerToken(header: string | undefined | null): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match ? match[1] : null;
}
