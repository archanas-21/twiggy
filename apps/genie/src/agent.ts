import { prisma } from '@twiggy/database';
import { config } from '@twiggy/config';
import { AppError, computeMemoryData, loadUserContext, refreshMemory, type AuthUser } from '@twiggy/core';
import type { CartViewJson, OrderViewJson } from '@twiggy/core';
import { GenieMcp } from './mcpClient';
import { runLocalTurn, type TurnResult } from './localPlanner';
import { runLlmTurn } from './llmAgent';
import { defaultPlannerState, type GenieEvent, type PlannerState, type PreviewUi, type TurnContext } from './types';

export interface ChatTurnInput {
  auth: AuthUser;
  token: string;
  conversationId?: string;
  message: string;
  providerPref?: 'auto' | 'llm' | 'local';
  emit: (e: GenieEvent) => void;
}

export interface ChatTurnOutput {
  conversationId: string;
  messageId: string;
  text: string;
  state: string;
  provider: 'local' | 'llm';
  model: string;
  toolCalls: number;
  latencyMs: number;
  cart: CartViewJson | null;
  preview: PreviewUi | null;
  order: OrderViewJson | null;
  needsUserResponse: boolean;
}

export function resolveProvider(pref?: 'auto' | 'llm' | 'local'): 'local' | 'llm' {
  const mode = pref && pref !== 'auto' ? pref : config.genieProvider;
  if (mode === 'local') return 'local';
  // The LLM path is only used when an API key is actually configured; otherwise fall back to the
  // deterministic local planner (which still calls the real MCP tools — never a fake ordering path).
  return config.aiApiKey.trim().length > 0 ? 'llm' : 'local';
}

function parseState(raw: string): PlannerState {
  try {
    const parsed = JSON.parse(raw) as Partial<PlannerState>;
    const def = defaultPlannerState();
    return {
      pending: parsed.pending ?? null,
      lang: parsed.lang === 'hi' ? 'hi' : 'en',
      lastAddedDishId: parsed.lastAddedDishId,
      lastRestaurantId: parsed.lastRestaurantId,
      lastPreview: parsed.lastPreview ?? null,
      lastOrderRef: parsed.lastOrderRef,
      lastQuery: parsed.lastQuery,
      turns: typeof parsed.turns === 'number' ? parsed.turns : 0,
    };
  } catch {
    return defaultPlannerState();
  }
}

function deriveState(result: TurnResult): string {
  if (result.order) return result.order.isActive ? 'TRACKING' : 'ORDER_PLACED';
  const pending = result.state.pending;
  if (pending?.kind === 'confirm' || pending?.kind === 'high_value') return 'AWAITING_CONFIRMATION';
  if (pending?.kind === 'clarify' || pending?.kind === 'substitute') return 'UNDERSTANDING_REQUEST';
  if (result.preview) return 'PREVIEW_READY';
  if (result.cart) return 'CART_UPDATED';
  return 'IDLE';
}

function chunkText(text: string, size = 56): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < text.length) {
    out.push(text.slice(i, i + size));
    i += size;
  }
  return out;
}

/**
 * Run one conversational turn for an authenticated user:
 * load conversation + profile + memory → open a real MCP session with the user's JWT →
 * run the chosen planner (LLM or deterministic local) → persist messages → emit `done`.
 */
export async function runChatTurn(input: ChatTurnInput): Promise<ChatTurnOutput> {
  const { auth, token, emit } = input;
  const started = Date.now();
  const userText = input.message.trim();
  if (!userText) throw new AppError('VALIDATION_ERROR', 'Message must not be empty.', 400);

  // ── Conversation (strictly scoped to the authenticated user) ─────────────
  let conversation = input.conversationId
    ? await prisma.conversation.findFirst({
        where: { id: input.conversationId, userId: auth.id },
        include: { messages: { orderBy: { createdAt: 'asc' }, take: 40 } },
      })
    : null;
  if (input.conversationId && !conversation) {
    throw new AppError('NOT_FOUND', 'Conversation not found.', 404);
  }
  if (!conversation) {
    conversation = await prisma.conversation.create({
      data: { userId: auth.id, title: userText.slice(0, 60), state: 'IDLE' },
      include: { messages: true },
    });
  }

  const history = conversation.messages
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .slice(-12)
    .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));
  const state = parseState(conversation.context);

  // ── User context + preference memory ─────────────────────────────────────
  const uctx = await loadUserContext(auth.id);
  let memory = null;
  try {
    const mem = await computeMemoryData(auth.id);
    memory = mem.orderCount > 0 ? mem : null;
  } catch {
    memory = null;
  }
  const ctx: TurnContext = {
    userId: auth.id,
    token,
    profile: {
      diet: uctx.profile.diet,
      allergens: uctx.profile.allergens,
      budget: uctx.profile.budget,
      city: uctx.profile.city,
      spicePreference: uctx.profile.spicePreference,
    },
    address: uctx.address
      ? { id: uctx.address.id, label: uctx.address.label, line1: uctx.address.line1, area: uctx.address.area, city: uctx.address.city }
      : null,
    memory,
    history,
    userText,
    state,
    provider: 'local',
  };

  await prisma.message.create({ data: { conversationId: conversation.id, role: 'user', content: userText } });

  const provider = resolveProvider(input.providerPref);
  const model = provider === 'llm' ? config.aiModel : 'local-planner-v1';
  ctx.provider = provider;

  emit({ type: 'meta', conversationId: conversation.id, provider, model });
  emit({ type: 'state', state: 'UNDERSTANDING_REQUEST' });

  const mcp = new GenieMcp(token, emit);
  let result: TurnResult;
  let toolTrace: GenieMcp['trace'] = [];
  try {
    await mcp.connect();
    emit({ type: 'state', state: 'SEARCHING' });
    if (provider === 'llm') {
      try {
        result = await runLlmTurn({ mcp, ctx, emit });
      } catch (e) {
        // Never leave the user stranded: if the LLM call fails, fall back to the local planner
        // on the same MCP session and say so honestly.
        console.error('[genie] LLM turn failed, falling back to local planner:', e instanceof Error ? e.message : e);
        result = await runLocalTurn({ mcp, ctx, emit });
        result.text = `(The AI model was unreachable, so I handled this with the built-in planner.)\n${result.text}`;
      }
    } else {
      result = await runLocalTurn({ mcp, ctx, emit });
    }
    toolTrace = [...mcp.trace];
  } catch (e) {
    console.error('[genie] turn failed:', e);
    toolTrace = [...mcp.trace];
    const message =
      e instanceof Error && /ECONNREFUSED|fetch failed|connect/i.test(e.message)
        ? "I can't reach the Twiggy ordering service right now, so nothing was ordered. Please try again in a moment."
        : `Something went wrong while handling that request, so nothing was ordered: ${e instanceof Error ? e.message : 'unknown error'}`;
    result = { text: message, state, needsUserResponse: state.pending !== null, cart: null, preview: null, order: null };
  } finally {
    await mcp.close();
  }

  // ── Stream the answer text, persist, finalise conversation ──────────────
  for (const piece of chunkText(result.text)) emit({ type: 'delta', text: piece });

  if (result.refreshMemory) {
    try {
      await refreshMemory(auth.id);
    } catch (e) {
      console.error('[genie] memory refresh failed:', e);
    }
  }

  const agentState = deriveState(result);
  const assistant = await prisma.message.create({
    data: {
      conversationId: conversation.id,
      role: 'assistant',
      content: result.text,
      toolTrace: JSON.stringify(toolTrace),
      meta: JSON.stringify({ cart: result.cart, preview: result.preview, order: result.order, agentState }),
    },
  });

  const shouldRetitle = conversation.title === 'New conversation' || conversation.messages.filter((m) => m.role === 'user').length === 0;
  await prisma.conversation.update({
    where: { id: conversation.id },
    data: {
      title: shouldRetitle ? userText.slice(0, 60) : conversation.title,
      state: agentState,
      context: JSON.stringify(result.state),
      activeOrderId:
        result.activeOrderId !== undefined
          ? result.activeOrderId
          : result.order && result.order.isActive
            ? result.order.id
            : conversation.activeOrderId,
    },
  });

  const output: ChatTurnOutput = {
    conversationId: conversation.id,
    messageId: assistant.id,
    text: result.text,
    state: agentState,
    provider,
    model,
    toolCalls: toolTrace.length,
    latencyMs: Date.now() - started,
    cart: result.cart,
    preview: result.preview,
    order: result.order,
    needsUserResponse: result.needsUserResponse,
  };

  emit({ type: 'state', state: agentState });
  emit({ type: 'done', ...output });
  return output;
}

// ──────────────────────────────────────────────────────────────
// Conversation listing / history (per-user)
// ──────────────────────────────────────────────────────────────

export async function listConversations(userId: string) {
  const rows = await prisma.conversation.findMany({
    where: { userId },
    orderBy: { updatedAt: 'desc' },
    take: 40,
    include: { _count: { select: { messages: true } } },
  });
  return rows.map((c) => ({
    id: c.id,
    title: c.title,
    state: c.state,
    activeOrderId: c.activeOrderId,
    messageCount: c._count.messages,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  }));
}

function safeJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function getConversation(userId: string, conversationId: string) {
  const conv = await prisma.conversation.findFirst({
    where: { id: conversationId, userId },
    include: { messages: { orderBy: { createdAt: 'asc' } } },
  });
  if (!conv) throw new AppError('NOT_FOUND', 'Conversation not found.', 404);
  const state = parseState(conv.context);
  return {
    id: conv.id,
    title: conv.title,
    state: conv.state,
    activeOrderId: conv.activeOrderId,
    pending: state.pending,
    createdAt: conv.createdAt.toISOString(),
    updatedAt: conv.updatedAt.toISOString(),
    messages: conv.messages.map((m) => ({
      id: m.id,
      role: m.role as 'user' | 'assistant',
      content: m.content,
      toolTrace: safeJson<unknown[]>(m.toolTrace, []),
      meta: safeJson<{ cart?: CartViewJson | null; preview?: PreviewUi | null; order?: OrderViewJson | null; agentState?: string }>(m.meta, {}),
      createdAt: m.createdAt.toISOString(),
    })),
  };
}

export async function deleteConversation(userId: string, conversationId: string): Promise<void> {
  const deleted = await prisma.conversation.deleteMany({ where: { id: conversationId, userId } });
  if (deleted.count === 0) throw new AppError('NOT_FOUND', 'Conversation not found.', 404);
}
