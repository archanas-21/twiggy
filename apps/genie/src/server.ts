import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import type { ServerResponse } from 'node:http';
import type { ZodType } from 'zod';
import { z } from 'zod';
import { config, isAllowedCorsOrigin } from '@twiggy/config';
import { prisma } from '@twiggy/database';
import { AppError, extractBearerToken, isAppError, verifyToken, type AuthUser } from '@twiggy/core';
import { chatRequestSchema } from '@twiggy/shared';
import { deleteConversation, getConversation, listConversations, resolveProvider, runChatTurn } from './agent';
import type { GenieEvent } from './types';

declare module 'fastify' {
  interface FastifyRequest {
    user?: AuthUser;
  }
}

function parseWith<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issues = result.error.issues.map((i) => ({ path: i.path.join('.') || '(root)', message: i.message }));
    const first = issues[0];
    throw new AppError('VALIDATION_ERROR', first ? `${first.path}: ${first.message}` : 'Invalid request', 400, { issues });
  }
  return result.data;
}

async function authenticate(request: FastifyRequest): Promise<{ auth: AuthUser; token: string }> {
  const token = extractBearerToken(request.headers.authorization);
  if (!token) throw new AppError('UNAUTHORIZED', 'Missing Authorization: Bearer <token> header.', 401);
  const auth = await verifyToken(token);
  request.user = auth;
  return { auth, token };
}

function writeEvent(res: ServerResponse, event: GenieEvent): void {
  res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
}

const chatBodySchema = chatRequestSchema.extend({
  provider: z.enum(['auto', 'llm', 'local']).optional(),
});

export async function buildGenieApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, bodyLimit: 1024 * 1024 });

  await app.register(cors, {
    origin: (origin, cb) => cb(null, isAllowedCorsOrigin(origin)),
    credentials: false,
    methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept'],
  });

  app.setErrorHandler((err, _request, reply) => {
    if (isAppError(err)) return reply.code(err.statusCode).send({ error: err.toJSON() });
    const fastifyErr = err as { statusCode?: number; message?: string };
    if (typeof fastifyErr.statusCode === 'number' && fastifyErr.statusCode >= 400 && fastifyErr.statusCode < 500) {
      return reply.code(fastifyErr.statusCode).send({ error: { code: 'VALIDATION_ERROR', message: fastifyErr.message || 'Bad request' } });
    }
    console.error('[genie] unhandled error:', err);
    return reply.code(500).send({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } });
  });

  app.setNotFoundHandler((request, reply) => {
    reply.code(404).send({
      error: { code: 'NOT_FOUND', message: `Route ${request.method} ${request.url.split('?')[0]} was not found.` },
    });
  });

  app.get('/health', async () => {
    let dbOk = true;
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch {
      dbOk = false;
    }
    const active = resolveProvider();
    return {
      ok: dbOk,
      service: 'twiggy-genie',
      db: dbOk ? 'up' : 'down',
      provider: { active, configured: config.genieProvider, llmConfigured: config.aiApiKey.trim().length > 0, model: active === 'llm' ? config.aiModel : 'local-planner-v1' },
      mcp: config.mcpBaseUrl,
      time: new Date().toISOString(),
    };
  });

  app.get('/', async () => {
    const active = resolveProvider();
    return {
      name: 'twiggy-genie',
      version: '1.0.0',
      description: 'TWIGGY Genie conversational ordering agent. Every ordering action goes through the remote MCP server using the end user\'s JWT.',
      provider: { active, configured: config.genieProvider, llmConfigured: config.aiApiKey.trim().length > 0, model: active === 'llm' ? config.aiModel : 'local-planner-v1' },
      endpoints: {
        chat: 'POST /api/chat  (SSE stream of meta/state/tool_call/tool_result/delta/cart/preview/order/done events)',
        conversations: 'GET /api/conversations · POST /api/conversations · GET /api/conversations/:id · DELETE /api/conversations/:id',
        provider: 'GET /api/provider',
        health: 'GET /health',
      },
      auth: 'Authorization: Bearer <JWT from the API /api/auth/login or POST /api/eval/token>',
    };
  });

  app.get('/api/provider', async () => {
    const active = resolveProvider();
    return {
      configured: config.genieProvider,
      active,
      llmConfigured: config.aiApiKey.trim().length > 0,
      model: active === 'llm' ? config.aiModel : 'local-planner-v1',
      llm: { baseUrl: config.aiBaseUrl, model: config.aiModel, configured: config.aiApiKey.trim().length > 0 },
    };
  });

  app.get('/api/conversations', async (request) => {
    const { auth } = await authenticate(request);
    return { conversations: await listConversations(auth.id) };
  });

  app.post('/api/conversations', async (request, reply) => {
    const { auth } = await authenticate(request);
    const body = (request.body ?? {}) as { title?: unknown };
    const title = typeof body.title === 'string' && body.title.trim().length > 0 ? body.title.trim().slice(0, 80) : 'New conversation';
    const conv = await prisma.conversation.create({ data: { userId: auth.id, title, state: 'IDLE' } });
    return reply.code(201).send({
      id: conv.id,
      title: conv.title,
      state: conv.state,
      activeOrderId: conv.activeOrderId,
      messageCount: 0,
      createdAt: conv.createdAt.toISOString(),
      updatedAt: conv.updatedAt.toISOString(),
    });
  });

  app.get('/api/conversations/:id', async (request) => {
    const { auth } = await authenticate(request);
    const { id } = request.params as { id: string };
    return getConversation(auth.id, id);
  });

  app.delete('/api/conversations/:id', async (request) => {
    const { auth } = await authenticate(request);
    const { id } = request.params as { id: string };
    await deleteConversation(auth.id, id);
    return { ok: true };
  });

  /**
   * Chat endpoint: validates the body + conversation ownership BEFORE switching to SSE, then streams
   * Genie events (`meta`, `state`, `tool_call`, `tool_result`, `cart`, `preview`, `order`, `delta`, `done`).
   */
  app.post('/api/chat', async (request: FastifyRequest, reply: FastifyReply) => {
    const { auth, token } = await authenticate(request);
    const body = parseWith(chatBodySchema, request.body);

    if (body.conversationId) {
      const owned = await prisma.conversation.findFirst({
        where: { id: body.conversationId, userId: auth.id },
        select: { id: true },
      });
      if (!owned) throw new AppError('NOT_FOUND', 'Conversation not found.', 404);
    }

    const raw = reply.raw;
    const origin = request.headers.origin;
    raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      ...(origin && isAllowedCorsOrigin(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {}),
    });
    reply.hijack();

    let finished = false;
    raw.write(': connected\n\n');
    const emit = (e: GenieEvent) => {
      if (finished || raw.writableEnded) return;
      try {
        writeEvent(raw, e);
      } catch {
        // client disconnected mid-stream
      }
    };

    try {
      // runChatTurn persists the turn and emits the terminal `done` event itself.
      await runChatTurn({
        auth,
        token,
        conversationId: body.conversationId,
        message: body.message,
        providerPref: body.provider,
        emit,
      });
    } catch (e) {
      const message = isAppError(e) ? e.message : 'Internal error while processing the chat turn.';
      console.error('[genie] chat error:', e);
      emit({ type: 'error', message });
      emit({
        type: 'done',
        conversationId: body.conversationId ?? '',
        messageId: '',
        text: message,
        state: 'IDLE',
        provider: resolveProvider(body.provider),
        model: 'n/a',
        toolCalls: 0,
        latencyMs: 0,
        cart: null,
        preview: null,
        order: null,
        needsUserResponse: false,
      });
    } finally {
      finished = true;
      if (!raw.writableEnded) raw.end();
    }
    return reply;
  });

  return app;
}
