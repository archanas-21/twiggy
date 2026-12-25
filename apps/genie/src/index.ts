import { config } from '@twiggy/config';
import { disconnectPrisma } from '@twiggy/database';
import { buildGenieApp } from './server';
import { resolveProvider } from './agent';

async function main() {
  const app = await buildGenieApp();
  const active = resolveProvider();
  await app.listen({ port: config.geniePort, host: '0.0.0.0' });
  console.log(`[genie] TWIGGY Genie agent listening on http://localhost:${config.geniePort}`);
  console.log(`[genie] MCP endpoint: ${config.mcpBaseUrl}/mcp`);
  console.log(
    `[genie] provider: ${active === 'llm' ? `llm (${config.aiModel} via ${config.aiBaseUrl})` : 'local deterministic planner'} · configured=${config.genieProvider} · llmConfigured=${config.aiApiKey.trim().length > 0}`,
  );

  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    console.log(`[genie] ${signal} received, shutting down…`);
    try {
      await app.close();
    } catch {
      // ignore close errors
    }
    await disconnectPrisma().catch(() => undefined);
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[genie] failed to start:', err);
  process.exit(1);
});
