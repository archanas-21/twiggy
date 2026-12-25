import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { config, isAllowedCorsOrigin } from '@twiggy/config';
import { extractBearerToken, isAppError, verifyToken, type AuthUser } from '@twiggy/core';
import { TOOL_NAMES, buildMcpServer } from './tools';

function rpcError(code: number, message: string) {
  return { jsonrpc: '2.0' as const, error: { code, message }, id: null };
}

export async function buildMcpApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, bodyLimit: 2 * 1024 * 1024 });

  // CORS allowlist (FRONTEND_URL + CORS_ORIGINS) so browser-based MCP clients work only from approved origins.
  app.addHook('onRequest', async (request, reply) => {
    const origin = request.headers.origin;
    if (origin && isAllowedCorsOrigin(origin)) {
      reply.header('Access-Control-Allow-Origin', origin);
      reply.header('Vary', 'Origin');
    }
    if (request.method === 'OPTIONS') {
      reply.header('Access-Control-Allow-Methods', 'POST, GET, DELETE, OPTIONS');
      reply.header(
        'Access-Control-Allow-Headers',
        (request.headers['access-control-request-headers'] as string | undefined) ??
          'Content-Type, Authorization, Accept, Mcp-Session-Id, MCP-Protocol-Version',
      );
      reply.header('Access-Control-Expose-Headers', 'Mcp-Session-Id, MCP-Protocol-Version');
      reply.header('Access-Control-Max-Age', '600');
      return reply.code(204).send();
    }
  });

  app.setErrorHandler((err, _request, reply) => {
    if (isAppError(err)) {
      return reply.code(err.statusCode).send({ error: err.toJSON() });
    }
    const fastifyErr = err as { statusCode?: number; message?: string };
    const statusCode = fastifyErr.statusCode;
    if (typeof statusCode === 'number' && statusCode >= 400 && statusCode < 500) {
      return reply.code(statusCode).send(rpcError(-32700, fastifyErr.message || 'Bad request'));
    }
    console.error('[mcp] unhandled error:', err);
    return reply.code(500).send(rpcError(-32603, 'Internal server error'));
  });

  app.setNotFoundHandler((request, reply) => {
    reply.code(404).send({ error: { code: 'NOT_FOUND', message: `Route ${request.method} ${request.url.split('?')[0]} was not found.`, allowed: false } });
  });

  app.get('/health', async () => ({
    ok: true,
    service: 'twiggy-mcp',
    transport: 'streamable-http',
    mode: 'stateless-json',
    endpoint: '/mcp',
    tools: [...TOOL_NAMES],
    time: new Date().toISOString(),
  }));

  app.get('/', async () => ({
    name: 'twiggy-mcp',
    version: '1.0.0',
    description: 'TWIGGY remote MCP server (official @modelcontextprotocol/sdk, Streamable HTTP, Bearer auth).',
    endpoint: `${config.mcpBaseUrl}/mcp`,
    auth: 'Authorization: Bearer <JWT from /api/auth/login or POST /api/eval/token>',
    tools: [...TOOL_NAMES],
    example: `curl -X POST ${config.mcpBaseUrl}/mcp -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'`,
  }));

  /**
   * Streamable HTTP endpoint. Stateless: every POST gets a fresh McpServer bound to the
   * verified user in the Bearer token, so identity can never be spoofed via tool arguments.
   */
  app.post('/mcp', async (request: FastifyRequest, reply: FastifyReply) => {
    const token = extractBearerToken(request.headers.authorization);
    if (!token) {
      return reply
        .code(401)
        .header('WWW-Authenticate', 'Bearer realm="twiggy-mcp"')
        .send(rpcError(-32001, 'Unauthorized: missing Authorization: Bearer <token> header.'));
    }
    let auth: AuthUser;
    try {
      auth = await verifyToken(token);
    } catch (e) {
      return reply
        .code(401)
        .header('WWW-Authenticate', 'Bearer realm="twiggy-mcp", error="invalid_token"')
        .send(rpcError(-32001, isAppError(e) ? e.message : 'Invalid or expired token.'));
    }

    const server = buildMcpServer(auth.id);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    const raw = reply.raw;
    // reply.hijack() bypasses Fastify's header pipeline, so CORS headers go straight on the raw response.
    if (request.headers.origin && isAllowedCorsOrigin(request.headers.origin)) {
      raw.setHeader('Access-Control-Allow-Origin', request.headers.origin);
      raw.setHeader('Vary', 'Origin');
    }
    raw.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id, MCP-Protocol-Version');

    let cleanedUp = false;
    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      void transport.close().catch(() => undefined);
      void server.close().catch(() => undefined);
    };
    raw.on('close', cleanup);

    reply.hijack();
    try {
      await server.connect(transport);
      await transport.handleRequest(request.raw, raw, request.body);
    } catch (err) {
      console.error('[mcp] request handling failed:', err);
      if (!raw.headersSent) {
        raw.writeHead(500, { 'Content-Type': 'application/json' });
        raw.end(JSON.stringify(rpcError(-32603, 'Internal server error')));
      } else if (!raw.writableEnded) {
        raw.end();
      }
    } finally {
      // JSON responses are fully written when handleRequest resolves.
      if (raw.writableEnded) cleanup();
      else raw.once('finish', cleanup);
    }
    return reply;
  });

  // Stateless server: no SSE stream (GET) and no session termination (DELETE) — per spec, answer 405.
  const methodNotAllowed = async (_request: FastifyRequest, reply: FastifyReply) =>
    reply
      .code(405)
      .header('Allow', 'POST')
      .send(
        rpcError(
          -32000,
          'Method not allowed. This stateless Streamable HTTP MCP endpoint accepts JSON-RPC requests via POST /mcp (with Authorization: Bearer <token>); it does not offer a server-initiated SSE stream or sessions.',
        ),
      );
  app.get('/mcp', methodNotAllowed);
  app.delete('/mcp', methodNotAllowed);

  return app;
}
