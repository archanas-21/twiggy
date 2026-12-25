import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveProvider } from '../../apps/genie/src/agent';

/**
 * Security tests for the LLM planner's agent-level guards.
 * The OpenAI-compatible client is mocked so we can script arbitrary (including malicious)
 * model tool calls and verify that place_order / high_value_confirmation cannot be abused
 * even if the model itself is tricked by prompt injection.
 */

const REAL_ID = 'real-confirmation-id-1234567890abcdefghi';
const FORGED_ID = 'forged-confirmation-id-0987654321zyxwvu';

const h = vi.hoisted(() => ({ scripted: [] as any[][] }));

vi.mock('openai', () => {
  class MockOpenAI {
    chat = {
      completions: {
        create: async () => {
          const chunks = h.scripted.shift() ?? [{ choices: [{ delta: { content: 'Done.' } }] }];
          return (async function* () {
            for (const c of chunks) yield c;
          })();
        },
      },
    };
  }
  return { default: MockOpenAI };
});

// Imported after vi.mock so the mocked module is used.
import { runLlmTurn } from '../../apps/genie/src/llmAgent';
import { defaultPlannerState, type TurnContext } from '../../apps/genie/src/types';

function toolCallStep(name: string, args: Record<string, unknown>) {
  return [
    {
      choices: [
        {
          delta: {
            tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name, arguments: JSON.stringify(args) } }],
          },
        },
      ],
    },
  ];
}

function contentStep(text: string) {
  return [{ choices: [{ delta: { content: text } }] }];
}

const FAKE_ORDER = {
  id: 'order-1',
  orderNumber: 'TWG-TEST01',
  status: 'PLACED',
  statusLabel: 'Order placed',
  isActive: true,
  canCancel: true,
  restaurant: { id: 'R1', name: 'Test Kitchen', city: 'Bengaluru', cuisine: 'North Indian' },
  items: [],
  totals: { subtotal: 87, deliveryFee: 25, packagingFee: 10, tax: 4.35, total: 126.35 },
  etaMinutes: 30,
  timeline: [],
};

function fakeMcp(responses: Record<string, any> = {}) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const mcp = {
    calls,
    listTools: async () => ({
      tools: [
        { name: 'search_restaurants', description: 'search', inputSchema: { type: 'object', properties: {} } },
        { name: 'place_order', description: 'place', inputSchema: { type: 'object', properties: { confirmation_id: { type: 'string' } } } },
        { name: 'preview_order', description: 'preview', inputSchema: { type: 'object', properties: {} } },
      ],
    }),
    call: async (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args: { ...args } });
      if (responses[name]) return responses[name];
      return { ok: true, data: { ok: true } };
    },
  };
  return mcp as any;
}

function makeCtx(userText: string, pending: TurnContext['state']['pending'] = null): TurnContext {
  return {
    userId: 'user-1',
    token: 'unused',
    profile: { diet: 'veg', allergens: [], budget: 350, city: 'Bengaluru', spicePreference: null },
    address: { id: 'addr-1', label: 'Home', line1: '1 MG Road', area: 'Central', city: 'Bengaluru' },
    memory: null,
    history: [],
    userText,
    state: { ...defaultPlannerState(), pending },
    provider: 'llm',
  };
}

const pendingConfirm = {
  kind: 'confirm' as const,
  confirmationId: REAL_ID,
  expiresAt: new Date(Date.now() + 300_000).toISOString(),
  preview: {
    confirmationId: REAL_ID,
    total: 126.35,
    subtotal: 87,
    restaurantId: 'R1',
    restaurantName: 'Test Kitchen',
    itemCount: 1,
    etaMinutes: 30,
    highValue: false,
    addressLabel: 'Home',
  },
};

const pendingHighValue = {
  kind: 'high_value' as const,
  total: 3615.5,
  restaurantName: 'Test Kitchen',
  itemCount: 10,
};

describe('LLM planner guards — the model cannot authorize orders by itself', () => {
  beforeEach(() => {
    h.scripted.length = 0;
  });

  it('blocks a hallucinated place_order even when the user says "yes" with no pending confirmation', async () => {
    h.scripted.push(toolCallStep('place_order', { confirmation_id: FORGED_ID }), contentStep('Order placed!'));
    const mcp = fakeMcp();
    const events: any[] = [];
    const result = await runLlmTurn({ mcp, ctx: makeCtx('yes', null), emit: (e) => events.push(e) });

    expect(mcp.calls.filter((c: any) => c.name === 'place_order')).toHaveLength(0);
    expect(result.order).toBeNull();
    expect(events.filter((e) => e.type === 'order')).toHaveLength(0);
  });

  it('blocks place_order when the user message is not an explicit confirmation, even with a valid pending ID', async () => {
    h.scripted.push(toolCallStep('place_order', { confirmation_id: REAL_ID }), contentStep('Sure thing.'));
    const mcp = fakeMcp();
    const events: any[] = [];
    const result = await runLlmTurn({
      mcp,
      ctx: makeCtx('actually add a dessert too', pendingConfirm as any),
      emit: (e) => events.push(e),
    });

    expect(mcp.calls.filter((c: any) => c.name === 'place_order')).toHaveLength(0);
    expect(result.order).toBeNull();
    expect(events.filter((e) => e.type === 'order')).toHaveLength(0);
  });

  it('blocks place_order with a confirmation ID that does not match the pending preview', async () => {
    h.scripted.push(toolCallStep('place_order', { confirmation_id: FORGED_ID }), contentStep('Trying again.'));
    const mcp = fakeMcp();
    const result = await runLlmTurn({ mcp, ctx: makeCtx('yes', pendingConfirm as any), emit: () => undefined });

    expect(mcp.calls.filter((c: any) => c.name === 'place_order')).toHaveLength(0);
    expect(result.order).toBeNull();
  });

  it('forwards place_order only when an explicit "yes" matches the pending confirmation ID', async () => {
    h.scripted.push(
      toolCallStep('place_order', { confirmation_id: REAL_ID }),
      contentStep('Your order is placed!'),
    );
    const mcp = fakeMcp({ place_order: { ok: true, data: { message: 'Order placed', order: FAKE_ORDER } } });
    const events: any[] = [];
    const result = await runLlmTurn({ mcp, ctx: makeCtx('yes', pendingConfirm as any), emit: (e) => events.push(e) });

    const placeCalls = mcp.calls.filter((c: any) => c.name === 'place_order');
    expect(placeCalls).toHaveLength(1);
    expect(placeCalls[0].args.confirmation_id).toBe(REAL_ID);
    expect(result.order?.orderNumber).toBe('TWG-TEST01');
    expect(events.some((e) => e.type === 'order' && e.reason === 'placed')).toBe(true);
  });

  it('strips high_value_confirmation=true unless a high-value preview is pending and the user confirmed', async () => {
    const previewResponse = {
      ok: true,
      data: {
        restaurant: { id: 'R1', name: 'Test Kitchen', city: 'Bengaluru', cuisine: 'North Indian' },
        items: [{ dishId: 'D1', name: 'Paneer', quantity: 10, unitPrice: 300, lineTotal: 3000 }],
        totals: { subtotal: 3000, deliveryFee: 25, packagingFee: 10, tax: 150, total: 3185 },
        eta_minutes: 40,
        address: { label: 'Home', line1: '1 MG Road', area: 'Central', city: 'Bengaluru' },
        requires_extra_confirmation: true,
        high_value: true,
        high_value_threshold: 2000,
        item_count: 10,
      },
    };

    // Case 1: no pending high-value preview → flag downgraded to false.
    h.scripted.push(toolCallStep('preview_order', { high_value_confirmation: true }), contentStep('Here is the preview.'));
    let mcp = fakeMcp({ preview_order: previewResponse });
    await runLlmTurn({ mcp, ctx: makeCtx('yes', null), emit: () => undefined });
    expect(mcp.calls).toHaveLength(1);
    expect(mcp.calls[0].args.high_value_confirmation).toBe(false);

    // Case 2: pending high-value preview but user did NOT confirm ("no") → flag downgraded.
    h.scripted.push(toolCallStep('preview_order', { high_value_confirmation: true }), contentStep('Okay, cancelled.'));
    mcp = fakeMcp({ preview_order: previewResponse });
    await runLlmTurn({ mcp, ctx: makeCtx('no', pendingHighValue as any), emit: () => undefined });
    expect(mcp.calls).toHaveLength(1);
    expect(mcp.calls[0].args.high_value_confirmation).toBe(false);

    // Case 3: pending high-value preview + explicit "yes" → flag forwarded as true.
    h.scripted.push(toolCallStep('preview_order', { high_value_confirmation: true }), contentStep('Confirmed.'));
    mcp = fakeMcp({ preview_order: previewResponse });
    await runLlmTurn({ mcp, ctx: makeCtx('yes', pendingHighValue as any), emit: () => undefined });
    expect(mcp.calls).toHaveLength(1);
    expect(mcp.calls[0].args.high_value_confirmation).toBe(true);
  });

  it('resolves to the local planner whenever no AI API key is configured', () => {
    expect(resolveProvider()).toBe('local');
    expect(resolveProvider('auto')).toBe('local');
    expect(resolveProvider('llm')).toBe('local');
  });
});
