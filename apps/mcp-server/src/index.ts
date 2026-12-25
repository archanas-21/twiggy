import { config } from '@twiggy/config';
import { buildMcpApp } from './server';

async function main() {
  const app = await buildMcpApp();
  await app.listen({ port: config.mcpPort, host: '0.0.0.0' });
  console.log(`[mcp] TWIGGY MCP server listening on http://localhost:${config.mcpPort}`);
  console.log(`[mcp]   Streamable HTTP endpoint: POST http://localhost:${config.mcpPort}/mcp  (Authorization: Bearer <JWT>)`);
  console.log(`[mcp]   Health: http://localhost:${config.mcpPort}/health`);

  const shutdown = async (signal: string) => {
    console.log(`[mcp] ${signal} received, shutting down…`);
    try {
      await app.close();
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[mcp] failed to start:', err);
  process.exit(1);
});
