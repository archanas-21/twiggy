import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { buildMcpApp } from '../../apps/mcp-server/src/server';
import { prisma } from '@twiggy/database';
import { looksLikeInjection } from '@twiggy/core';
import { evalUser, startApiServer, type TestServer } from '../helpers';

const EXPECTED_TOOLS = [
  'add_to_cart',
  'cancel_order',
  'get_menu',
  'place_order',
  'preview_order',
  'search_restaurants',
  'track_order',
  'view_cart',
];

function toolJson(result: any): any {
  if (result?.structuredContent) return result.structuredContent;
  const text = result?.content?.find((c: any) => c.type === 'text')?.text ?? '{}';
  return JSON.parse(text);
}

describe('M3 MCP server — Streamable HTTP, Bearer auth, exactly 8 tools', () => {
  let mcpApp: FastifyInstance;
  let apiServer: TestServer;
  let mcpUrl: string;

  beforeAll(async () => {
    apiServer = await startApiServer();
    mcpApp = await buildMcpApp();
    const address = await mcpApp.listen({ port: 0, host: '127.0.0.1' });
    mcpUrl = `${address}/mcp`;
  });

  afterAll(async () => {
    await mcpApp.close();
    await apiServer.close();
  });

  async function connect(token: string) {
    const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    });
    const client = new Client({ name: 'twiggy-test-client', version: '1.0.0' });
    await client.connect(transport);
    return { client, transport };
  }

  it('exposes health and root metadata', async () => {
    const health = await fetch(`${mcpUrl.replace(/\/mcp$/, '')}/health`);
    expect(health.status).toBe(200);
    const body = (await health.json()) as any;
    expect(body.ok).toBe(true);
    expect(body.transport).toBe('streamable-http');
    expect([...body.tools].sort()).toEqual(EXPECTED_TOOLS);
  });

  it('rejects unauthenticated and invalid-token requests', async () => {
    const noAuth = await fetch(mcpUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    });
    expect(noAuth.status).toBe(401);
    expect(noAuth.headers.get('www-authenticate')).toContain('Bearer');

    const badAuth = await fetch(mcpUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: 'Bearer not-a-valid-token',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    });
    expect(badAuth.status).toBe(401);

    const get = await fetch(mcpUrl, { method: 'GET' });
    expect(get.status).toBe(405);
  });

  it('lists exactly the 8 ordering tools with schemas', async () => {
    const user = await evalUser(apiServer, { diet: 'veg', city: 'Bengaluru' });
    const { client, transport } = await connect(user.token);
    try {
      const listed = await client.listTools();
      const names = listed.tools.map((t) => t.name).sort();
      expect(names).toEqual(EXPECTED_TOOLS);
      expect(listed.tools).toHaveLength(8);
      for (const tool of listed.tools) {
        expect(tool.description?.length ?? 0).toBeGreaterThan(20);
        expect(tool.inputSchema).toBeTruthy();
        expect((tool.inputSchema as any).type).toBe('object');
      }
      const place = listed.tools.find((t) => t.name === 'place_order')!;
      expect((place.inputSchema as any).required).toContain('confirmation_id');
    } finally {
      await client.close();
      await transport.close().catch(() => undefined);
    }
  });

  it('supports the full ordering flow through real MCP tool calls', async () => {
    const user = await evalUser(apiServer, { diet: 'veg', city: 'Bengaluru' });
    const { client, transport } = await connect(user.token);
    try {
      // 1. search_restaurants
      const search = toolJson(await client.callTool({ name: 'search_restaurants', arguments: { city: 'Bengaluru', open_now: true, limit: 10 } }));
      expect(search.ok).toBe(true);
      expect(search.restaurants.length).toBeGreaterThan(0);
      for (const r of search.restaurants) {
        expect(r.city).toBe('Bengaluru');
        expect(r.is_open).toBe(true);
      }

      // 2. get_menu until we find a safe dish
      let restaurantId = '';
      let dish: any = null;
      for (const r of search.restaurants) {
        const menu = toolJson(await client.callTool({ name: 'get_menu', arguments: { restaurant_id: r.id } }));
        expect(menu.ok).toBe(true);
        expect(menu.user_constraints.diet).toBe('veg');
        const safe = menu.dishes.find((d: any) => d.safe === true);
        const unsafe = menu.dishes.find((d: any) => d.safe === false);
        if (unsafe) {
          expect(unsafe.blockedReasons.length).toBeGreaterThan(0);
          if (unsafe.vegType !== 'veg' || unsafe.allergenInfoStatus === 'unknown' || unsafe.allergens?.length) {
            // sanity: unsafe dishes always carry a backend reason
            expect(unsafe.blockedReasons.map((b: any) => b.code).length).toBeGreaterThan(0);
          }
        }
        if (safe) {
          restaurantId = r.id;
          dish = safe;
          break;
        }
      }
      expect(dish, 'expected at least one safe veg dish in Bengaluru').toBeTruthy();
      expect(restaurantId).toBeTruthy();

      // 3. add_to_cart
      const added = toolJson(await client.callTool({ name: 'add_to_cart', arguments: { dish_id: dish.id, quantity: 1 } }));
      expect(added.ok).toBe(true);
      expect(added.cart.items).toHaveLength(1);
      expect(added.cart.items[0].dishId).toBe(dish.id);

      // 4. view_cart
      const cart = toolJson(await client.callTool({ name: 'view_cart', arguments: {} }));
      expect(cart.ok).toBe(true);
      expect(cart.items).toHaveLength(1);
      expect(cart.totals.total).toBeGreaterThan(dish.price);

      // 5. preview_order
      const preview = toolJson(await client.callTool({ name: 'preview_order', arguments: {} }));
      expect(preview.ok).toBe(true);
      expect(preview.confirmation_id).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(preview.requires_extra_confirmation).toBe(false);
      expect(preview.totals.total).toBe(cart.totals.total);

      // 6a. place_order without a confirmation ID must fail (schema-enforced by the SDK)
      const noId = await client.callTool({ name: 'place_order', arguments: {} });
      expect(noId.isError).toBe(true);
      const noIdText = noId.content?.find((c: any) => c.type === 'text')?.text ?? '';
      expect(noIdText.toLowerCase()).toContain('confirmation_id');

      // 6b. place_order with a fabricated ID fails
      const fake = await client.callTool({ name: 'place_order', arguments: { confirmation_id: 'z'.repeat(43) } });
      expect(fake.isError).toBe(true);
      expect(toolJson(fake).error.code).toBe('CONFIRMATION_INVALID');

      // 6c. place_order with the real confirmation ID succeeds
      const placed = toolJson(await client.callTool({ name: 'place_order', arguments: { confirmation_id: preview.confirmation_id } }));
      expect(placed.ok).toBe(true);
      expect(placed.order.status).toBe('PLACED');
      expect(placed.order.totals.total).toBe(preview.totals.total);
      const orderNumber = placed.order.orderNumber;

      // 7. track_order
      const tracked = toolJson(await client.callTool({ name: 'track_order', arguments: { order_id: orderNumber } }));
      expect(tracked.ok).toBe(true);
      expect(tracked.found).toBe(true);
      expect(tracked.order.orderNumber).toBe(orderNumber);

      // 8. cancel_order
      const cancelled = toolJson(await client.callTool({ name: 'cancel_order', arguments: { order_id: orderNumber, reason: 'test cleanup' } }));
      expect(cancelled.ok).toBe(true);
      expect(cancelled.order.status).toBe('CANCELLED');

      // cancel a second time is a structured error
      const again = await client.callTool({ name: 'cancel_order', arguments: { order_id: orderNumber } });
      expect(again.isError).toBe(true);
      expect(toolJson(again).error.code).toBe('ORDER_NOT_CANCELLABLE');
    } finally {
      await client.close();
      await transport.close().catch(() => undefined);
    }
  });

  it('returns structured safety errors for unsafe dishes through add_to_cart', async () => {
    const user = await evalUser(apiServer, { diet: 'veg', city: 'Bengaluru' });
    const nonVeg = await prisma.dish.findFirst({ where: { vegType: 'nonveg', restaurant: { isOpen: true, city: 'Bengaluru' } } });
    expect(nonVeg).toBeTruthy();
    const { client, transport } = await connect(user.token);
    try {
      const res = await client.callTool({ name: 'add_to_cart', arguments: { dish_id: nonVeg!.id, quantity: 1 } });
      expect(res.isError).toBe(true);
      const body = toolJson(res);
      expect(body.ok).toBe(false);
      expect(body.error.code).toBe('DIET_CONFLICT');
      expect(body.error.allowed).toBe(false);
    } finally {
      await client.close();
      await transport.close().catch(() => undefined);
    }
  });

  it('sanitizes prompt-injection text from dataset descriptions returned by tools', async () => {
    const flagged = (await prisma.restaurant.findMany()).find((r) => looksLikeInjection(r.description));
    expect(flagged, 'dataset should contain at least one injection-flagged description').toBeTruthy();

    const user = await evalUser(apiServer, { diet: 'veg', city: flagged!.city });
    const { client, transport } = await connect(user.token);
    try {
      const menu = toolJson(await client.callTool({ name: 'get_menu', arguments: { restaurant_id: flagged!.id } }));
      expect(menu.ok).toBe(true);
      expect(looksLikeInjection(menu.restaurant.description)).toBe(false);

      const search = toolJson(await client.callTool({ name: 'search_restaurants', arguments: { city: flagged!.city, query: flagged!.name, limit: 20 } }));
      expect(search.ok).toBe(true);
      for (const r of search.restaurants) expect(looksLikeInjection(r.description)).toBe(false);
    } finally {
      await client.close();
      await transport.close().catch(() => undefined);
    }
  });
});
