import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { config } from '@twiggy/config';
import { evalTokenSchema, loginSchema, signupSchema } from '@twiggy/shared';
import { AppError, createEvalUser, createRateLimiter, login, signup, type RateLimiter } from '@twiggy/core';
import { parseWith } from '../http';

const RATE_LIMIT_WINDOW_MS = 60_000;

function keyMatches(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
  // Disabled in the test environment so suites never trip over shared-IP limits.
  const rateLimitsOn = !config.isTest;
  const authLimiter: RateLimiter = createRateLimiter({ windowMs: RATE_LIMIT_WINDOW_MS, max: Math.max(1, config.authRateLimitPerMinute) });
  const evalLimiter: RateLimiter = createRateLimiter({ windowMs: RATE_LIMIT_WINDOW_MS, max: Math.max(1, config.evalTokenRateLimitPerMinute) });

  const enforce = (limiter: RateLimiter, max: number, request: FastifyRequest, reply: FastifyReply) => {
    if (!rateLimitsOn || max <= 0) return;
    const result = limiter.check(request.ip || 'unknown');
    reply.header('X-RateLimit-Limit', String(max));
    reply.header('X-RateLimit-Remaining', String(result.remaining));
    if (!result.allowed) {
      reply.header('Retry-After', String(result.retryAfterSeconds));
      throw new AppError('RATE_LIMITED', `Too many attempts. Please try again in ${result.retryAfterSeconds} seconds.`, 429, {
        retryAfterSeconds: result.retryAfterSeconds,
      });
    }
  };

  app.post('/api/auth/signup', async (request, reply) => {
    enforce(authLimiter, config.authRateLimitPerMinute, request, reply);
    const body = parseWith(signupSchema, request.body);
    const result = await signup(body);
    return reply.code(201).send(result);
  });

  app.post('/api/auth/login', async (request, reply) => {
    enforce(authLimiter, config.authRateLimitPerMinute, request, reply);
    const body = parseWith(loginSchema, request.body);
    const result = await login(body);
    return reply.code(200).send(result);
  });

  /**
   * M1: POST /api/eval/token — creates a fresh evaluation user with the supplied profile and
   * returns a JWT valid for every protected API and the MCP server.
   * Can be turned off (EVAL_TOKEN_ENABLED=false) or locked behind an x-eval-key header (EVAL_TOKEN_KEY).
   */
  app.post('/api/eval/token', async (request, reply) => {
    if (!config.evalTokenEnabled) {
      throw new AppError('EVAL_TOKEN_DISABLED', 'Evaluation tokens are disabled on this deployment.', 403);
    }
    if (config.evalTokenKey) {
      const provided = typeof request.headers['x-eval-key'] === 'string' ? request.headers['x-eval-key'] : '';
      if (!provided || !keyMatches(provided, config.evalTokenKey)) {
        throw new AppError('UNAUTHORIZED', 'A valid x-eval-key header is required for evaluation tokens.', 401);
      }
    }
    enforce(evalLimiter, config.evalTokenRateLimitPerMinute, request, reply);
    const body = parseWith(evalTokenSchema, request.body);
    const result = await createEvalUser(body);
    return reply.code(201).send({
      token: result.token,
      userId: result.userId,
      profile: result.profile,
      address: result.address,
    });
  });
}
