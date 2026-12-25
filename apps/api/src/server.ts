import { config } from '@twiggy/config';
import { startSimulator, stopSimulator } from '@twiggy/core';
import { buildApp } from './app';

async function main() {
  const app = await buildApp({ logger: false });
  app.addHook('onClose', async () => {
    stopSimulator();
  });

  if (config.simEnabled) {
    startSimulator();
    console.log(`[api] order simulator started (tick ${config.orderSimTickMs} ms, speedup ${config.orderSimSpeedup}×)`);
  } else {
    console.log('[api] order simulator disabled (SIM_ENABLED=false)');
  }

  await app.listen({ port: config.port, host: '0.0.0.0' });
  console.log(`[api] TWIGGY API listening on http://localhost:${config.port}`);
  console.log(`[api] health: http://localhost:${config.port}/health   meta: http://localhost:${config.port}/api/meta`);

  const shutdown = async (signal: string) => {
    console.log(`[api] ${signal} received, shutting down…`);
    try {
      stopSimulator();
      await app.close();
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[api] failed to start:', err);
  process.exit(1);
});
