'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  ChefHat,
  CircleAlert,
  Clock,
  History,
  LoaderCircle,
  MapPin,
  MessageSquare,
  Plus,
  ReceiptText,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
  TriangleAlert,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '@/components/auth-provider';
import { useCart } from '@/components/cart-provider';
import { Alert, Badge, Button, Card, PageLoader, Spinner, VegMark } from '@/components/ui';
import { apiFetch, genieFetch, streamChat } from '@/lib/api';
import {
  AGENT_STATE_LABELS,
  allergenLabel,
  dietLabel,
  errorMessage,
  inr,
  timeAgo,
  type CartView,
  type ChatMessageView,
  type ConversationDetail,
  type ConversationSummary,
  type GenieEvent,
  type OrderView,
  type PreviewUi,
  type ProviderInfo,
  type ToolTrace,
} from '@/lib/types';
import { cn } from '@/lib/utils';

const SUGGESTIONS = [
  'Order a chilli paneer under ₹400',
  'Make it two',
  'Swap the paneer for something less spicy',
  'Find something cheaper',
  'Track my order',
  'What did I order last time?',
];

let uidCounter = 0;
function uid(prefix: string): string {
  uidCounter += 1;
  return `${prefix}-${Date.now()}-${uidCounter}`;
}

function GenieInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { token, me, ready } = useAuth();
  const { cart, setCart, refresh: refreshCart } = useCart();

  const [conversations, setConversations] = React.useState<ConversationSummary[]>([]);
  const [activeConvId, setActiveConvId] = React.useState<string | null>(null);
  const [messages, setMessages] = React.useState<ChatMessageView[]>([]);
  const [input, setInput] = React.useState<string>('');
  const [busy, setBusy] = React.useState(false);
  const [convLoading, setConvLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [provider, setProvider] = React.useState<ProviderInfo | null>(null);
  const [activePreview, setActivePreview] = React.useState<PreviewUi | null>(null);
  const [activeOrder, setActiveOrder] = React.useState<OrderView | null>(null);

  const bottomRef = React.useRef<HTMLDivElement | null>(null);
  const prefillApplied = React.useRef(false);

  React.useEffect(() => {
    if (ready && !token) router.replace('/auth');
  }, [ready, token, router]);

  React.useEffect(() => {
    if (prefillApplied.current) return;
    const q = params.get('q');
    if (q) {
      setInput(q);
      prefillApplied.current = true;
    }
  }, [params]);

  const loadConversations = React.useCallback(async () => {
    if (!token) return;
    try {
      const res = await genieFetch<{ conversations: ConversationSummary[] }>('/api/conversations', { token });
      setConversations(res.conversations ?? []);
    } catch {
      // sidebar list is best-effort
    }
  }, [token]);

  React.useEffect(() => {
    if (!token) return;
    void loadConversations();
    (async () => {
      try {
        const info = await genieFetch<ProviderInfo>('/api/provider', { token });
        setProvider(info);
      } catch {
        // provider info is cosmetic
      }
    })();
  }, [token, loadConversations]);

  React.useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages]);

  const resetDraft = () => {
    setActiveConvId(null);
    setMessages([]);
    setActivePreview(null);
    setActiveOrder(null);
    setError(null);
  };

  const openConversation = async (id: string) => {
    if (busy) return;
    setError(null);
    setConvLoading(true);
    try {
      const detail = await genieFetch<ConversationDetail>(`/api/conversations/${encodeURIComponent(id)}`, { token });
      setActiveConvId(detail.id);
      const mapped: ChatMessageView[] = detail.messages.map((m) => ({
        id: m.id,
        role: m.role,
        text: m.content,
        toolTrace: Array.isArray(m.toolTrace) ? m.toolTrace : [],
        state: m.meta?.agentState,
        preview: m.meta?.preview ?? null,
        order: m.meta?.order ?? null,
        cart: m.meta?.cart ?? null,
      }));
      setMessages(mapped);
      const lastAssistant = [...mapped].reverse().find((m) => m.role === 'assistant');
      setActivePreview(lastAssistant?.preview ?? null);
      setActiveOrder(lastAssistant?.order ?? null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setConvLoading(false);
    }
  };

  const deleteConversation = async (id: string) => {
    if (busy) return;
    try {
      await genieFetch(`/api/conversations/${encodeURIComponent(id)}`, { method: 'DELETE', token });
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (id === activeConvId) resetDraft();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const patchAssistant = (id: string, patch: (m: ChatMessageView) => ChatMessageView) => {
    setMessages((prev) => prev.map((m) => (m.id === id ? patch(m) : m)));
  };

  const handleEvent = (ev: GenieEvent, assistantId: string) => {
    switch (ev.type) {
      case 'meta':
        setActiveConvId(ev.conversationId);
        patchAssistant(assistantId, (m) => ({ ...m, provider: ev.provider, model: ev.model }));
        break;
      case 'state':
        patchAssistant(assistantId, (m) => ({ ...m, state: ev.state }));
        break;
      case 'tool_call':
        patchAssistant(assistantId, (m) => ({
          ...m,
          toolTrace: [...m.toolTrace, { id: ev.id, name: ev.name, arguments: ev.arguments ?? {} }],
        }));
        break;
      case 'tool_result':
        patchAssistant(assistantId, (m) => ({
          ...m,
          toolTrace: m.toolTrace.map((t) =>
            t.id === ev.id ? { ...t, ok: ev.ok, latencyMs: ev.latencyMs, summary: ev.summary, error: ev.error } : t,
          ),
        }));
        break;
      case 'delta':
        patchAssistant(assistantId, (m) => ({ ...m, text: m.text + ev.text }));
        break;
      case 'cart':
        if (ev.cart) setCart(ev.cart);
        patchAssistant(assistantId, (m) => ({ ...m, cart: ev.cart }));
        break;
      case 'preview':
        setActivePreview(ev.preview);
        patchAssistant(assistantId, (m) => ({ ...m, preview: ev.preview }));
        break;
      case 'order':
        setActiveOrder(ev.order);
        if (ev.reason === 'placed' || ev.reason === 'cancelled') setActivePreview(null);
        patchAssistant(assistantId, (m) => ({ ...m, order: ev.order, ...(ev.reason === 'placed' ? { preview: null } : {}) }));
        break;
      case 'done':
        setActiveConvId(ev.conversationId);
        if (ev.cart) setCart(ev.cart);
        setActivePreview(ev.preview);
        setActiveOrder(ev.order);
        patchAssistant(assistantId, (m) => ({
          ...m,
          text: ev.text || m.text,
          state: ev.state,
          provider: ev.provider,
          model: ev.model,
          latencyMs: ev.latencyMs,
          preview: ev.preview,
          order: ev.order,
          cart: ev.cart,
          needsUserResponse: ev.needsUserResponse,
          streaming: false,
          toolTrace: m.toolTrace,
        }));
        void loadConversations();
        void refreshCart();
        break;
      case 'error':
        patchAssistant(assistantId, (m) => ({ ...m, error: ev.message, streaming: false }));
        setError(ev.message);
        break;
    }
  };

  const send = async (raw: string) => {
    const text = raw.trim();
    if (!text || busy || !token) return;
    setError(null);
    setBusy(true);
    setInput('');
    const userMsg: ChatMessageView = { id: uid('u'), role: 'user', text, toolTrace: [] };
    const assistantId = uid('a');
    const assistantMsg: ChatMessageView = { id: assistantId, role: 'assistant', text: '', toolTrace: [], streaming: true };
    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    // The backend owns order placement; the UI only relays user-approved text ("yes"/"no") as a normal chat turn.
    setActivePreview((p) => {
      if (p && /^(yes|y|confirm|place|order it|haan|ha)\b/i.test(text)) return p;
      if (/^(no|nope|cancel|don'?t|nahi)\b/i.test(text)) return null;
      return p;
    });
    try {
      await streamChat(token, text, activeConvId ?? undefined, (ev) => handleEvent(ev, assistantId));
    } catch (e) {
      const msg = errorMessage(e);
      setError(msg);
      patchAssistant(assistantId, (m) => ({
        ...m,
        error: msg,
        streaming: false,
        text: m.text || 'Genie could not answer that turn.',
      }));
    } finally {
      setBusy(false);
      patchAssistant(assistantId, (m) => (m.streaming ? { ...m, streaming: false } : m));
    }
  };

  if (!ready || (token && !me)) return <PageLoader label="Waking up Genie…" />;
  if (!token) return null;

  const profile = me!.profile;
  const waitingForConfirmation = Boolean(activePreview && !busy);
  const lastAssistantState = [...messages].reverse().find((m) => m.role === 'assistant')?.state;

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-ink text-cream">
            <Sparkles className="h-5 w-5 text-coral" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-[-0.03em] text-ink">Genie</h1>
            <p className="text-xs text-ink-soft">
              Your safe-ordering agent · every action goes through the same 8 MCP tools as any other client.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={provider?.active === 'llm' ? 'coral' : 'neutral'}>
            <Bot className="h-3 w-3" />
            {provider
              ? provider.active === 'llm'
                ? `LLM · ${provider.model}`
                : `Local planner · ${provider.model}`
              : 'Checking provider…'}
          </Badge>
          {lastAssistantState ? (
            <Badge tone={lastAssistantState === 'AWAITING_CONFIRMATION' ? 'amber' : lastAssistantState === 'ORDER_PLACED' || lastAssistantState === 'TRACKING' ? 'sage' : 'sky'}>
              {AGENT_STATE_LABELS[lastAssistantState] ?? lastAssistantState}
            </Badge>
          ) : null}
        </div>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)_360px]">
        {/* Conversations sidebar */}
        <aside className="hidden flex-col lg:flex">
          <Card className="flex min-h-[70vh] flex-col p-3">
            <Button variant="dark" size="sm" className="w-full" onClick={resetDraft} disabled={busy}>
              <Plus className="h-3.5 w-3.5" /> New chat
            </Button>
            <p className="mt-4 px-1 text-[11px] font-bold tracking-[0.16em] text-ink-faint uppercase">Conversations</p>
            <div className="scroll-thin mt-2 flex-1 space-y-1 overflow-y-auto">
              {conversations.length === 0 ? (
                <p className="px-1 py-3 text-xs text-ink-faint">No conversations yet. Say hi to Genie.</p>
              ) : (
                conversations.map((c) => (
                  <div
                    key={c.id}
                    className={cn(
                      'group flex items-start gap-1 rounded-xl px-2 py-2 transition',
                      activeConvId === c.id ? 'bg-coral-soft/70' : 'hover:bg-parchment/70',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => void openConversation(c.id)}
                      className="min-w-0 flex-1 cursor-pointer text-left"
                    >
                      <p className="truncate text-xs font-bold text-ink">{c.title || 'Untitled chat'}</p>
                      <p className="mt-0.5 truncate text-[11px] text-ink-faint">
                        {AGENT_STATE_LABELS[c.state] ?? c.state} · {timeAgo(c.updatedAt)}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteConversation(c.id)}
                      title="Delete conversation"
                      className="cursor-pointer rounded-lg p-1 text-ink-faint opacity-0 transition group-hover:opacity-100 hover:bg-crimson-soft hover:text-crimson"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </Card>
        </aside>

        {/* Chat */}
        <section className="flex min-w-0 flex-col">
          <Card className="flex h-[72vh] min-h-[520px] flex-col overflow-hidden">
            <div className="scroll-thin flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
              {convLoading ? (
                <div className="flex justify-center py-10">
                  <Spinner />
                </div>
              ) : messages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center px-4 text-center">
                  <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-coral-soft text-coral-dark">
                    <ChefHat className="h-7 w-7" />
                  </span>
                  <h2 className="mt-4 text-lg font-bold text-ink">
                    Hi {me!.name.split(' ')[0]}, tell Genie what you&apos;re craving
                  </h2>
                  <p className="mt-1 max-w-md text-sm text-ink-soft">
                    Genie knows you&apos;re {dietLabel(profile.diet)} in {profile.city}
                    {profile.allergens.length ? ` and avoids ${profile.allergens.map(allergenLabel).join(', ')}` : ''}. It will
                    always show a preview and wait for your explicit confirmation before placing an order.
                  </p>
                  <div className="mt-5 flex flex-wrap justify-center gap-2">
                    {SUGGESTIONS.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => void send(s)}
                        className="cursor-pointer rounded-full border border-line bg-white px-3.5 py-1.5 text-xs font-semibold text-ink-soft transition hover:border-coral/50 hover:text-coral-dark"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((m) => <MessageBubble key={m.id} m={m} />)
              )}
              <div ref={bottomRef} />
            </div>

            {error ? (
              <div className="px-4 pb-2 sm:px-5">
                <Alert tone="crimson" className="py-2">
                  {error}
                </Alert>
              </div>
            ) : null}

            {waitingForConfirmation && activePreview ? (
              <div className="border-t border-line bg-amber-soft/60 px-4 py-2.5 sm:px-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-amber">
                    Genie is waiting for your confirmation — {inr(activePreview.totals.total)} at {activePreview.restaurant.name}.
                  </p>
                  <div className="flex gap-2">
                    <Button size="sm" variant="success" onClick={() => void send('yes')}>
                      <Check className="h-3.5 w-3.5" /> Confirm order
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => void send('no')}>
                      <X className="h-3.5 w-3.5" /> Cancel
                    </Button>
                  </div>
                </div>
              </div>
            ) : null}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void send(input);
              }}
              className="flex items-end gap-2 border-t border-line bg-white p-3 sm:p-4"
            >
              <textarea
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void send(input);
                  }
                }}
                placeholder={waitingForConfirmation ? 'Type “yes” to place the order or “no” to change it…' : 'Ask Genie to find, plan or track food…'}
                className="field max-h-32 min-h-[44px] flex-1 resize-none py-2.5"
                disabled={busy}
                aria-label="Message Genie"
              />
              <Button type="submit" size="icon" className="h-11 w-11" disabled={busy || !input.trim()} aria-label="Send message">
                {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </Button>
            </form>
          </Card>

          {/* Compact mobile suggestions */}
          <div className="scroll-thin mt-3 flex gap-2 overflow-x-auto pb-1 lg:hidden">
            {SUGGESTIONS.slice(0, 4).map((s) => (
              <button
                key={s}
                type="button"
                disabled={busy}
                onClick={() => void send(s)}
                className="shrink-0 cursor-pointer rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink-soft disabled:opacity-50"
              >
                {s}
              </button>
            ))}
          </div>
        </section>

        {/* Right panel */}
        <aside className="flex min-w-0 flex-col gap-4">
          {/* Profile constraints */}
          <Card className="p-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-sage" />
              <p className="text-sm font-bold text-ink">Enforced for you</p>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <Badge tone="sage">{dietLabel(profile.diet)}</Badge>
              {profile.allergens.length > 0 ? (
                profile.allergens.map((a) => (
                  <Badge key={a} tone="crimson">
                    No {allergenLabel(a)}
                  </Badge>
                ))
              ) : (
                <Badge tone="neutral">No allergies set</Badge>
              )}
              <Badge tone="outline">
                <MapPin className="h-3 w-3" /> {profile.city}
              </Badge>
              {profile.budget ? <Badge tone="amber">Soft budget {inr(profile.budget)}</Badge> : null}
            </div>
            <p className="mt-2.5 text-[11px] leading-relaxed text-ink-faint">
              Chat requests can tighten these constraints (e.g. a stated budget) but never loosen them.
            </p>
          </Card>

          {/* Pending preview */}
          {activePreview ? (
            <Card className={cn('overflow-hidden border-2 p-0', activePreview.requiresExtraConfirmation ? 'border-coral' : 'border-ink/80')}>
              <div className="flex items-center justify-between gap-2 bg-ink px-4 py-2.5 text-cream">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wide uppercase">
                  <ReceiptText className="h-3.5 w-3.5 text-coral" /> Order preview
                </span>
                <span className="text-[11px] text-cream/70">Not placed yet</span>
              </div>
              <div className="space-y-3 p-4">
                <div>
                  <p className="text-sm font-bold text-ink">{activePreview.restaurant.name}</p>
                  <p className="text-xs text-ink-soft">
                    {activePreview.restaurant.cuisine} · {activePreview.restaurant.city} · ~{activePreview.etaMinutes} min
                  </p>
                </div>
                <ul className="space-y-1.5 border-t border-dashed border-line pt-3">
                  {activePreview.items.map((it) => (
                    <li key={it.dishId} className="flex items-start justify-between gap-2 text-xs">
                      <span className="min-w-0 text-ink">
                        <span className="font-semibold">{it.quantity}×</span> {it.name}
                        <span className="block text-[11px] text-ink-faint">
                          {inr(it.unitPrice)} each
                        </span>
                      </span>
                      <span className="shrink-0 font-semibold text-ink">{inr(it.lineTotal)}</span>
                    </li>
                  ))}
                </ul>
                <dl className="space-y-1 border-t border-dashed border-line pt-3 text-xs">
                  <Row label="Subtotal" value={inr(activePreview.totals.subtotal)} />
                  <Row label="Delivery" value={inr(activePreview.totals.deliveryFee)} />
                  <Row label="Packaging" value={inr(activePreview.totals.packagingFee)} />
                  <Row label={`GST (5%)`} value={inr(activePreview.totals.tax)} />
                  <div className="flex items-center justify-between border-t border-line pt-1.5 text-sm font-bold text-ink">
                    <span>Total</span>
                    <span>{inr(activePreview.totals.total)}</span>
                  </div>
                </dl>
                <p className="flex items-start gap-1.5 rounded-xl bg-parchment px-3 py-2 text-[11px] text-ink-soft">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    Deliver to <strong className="text-ink">{activePreview.address.label}</strong>: {activePreview.address.line1},{' '}
                    {activePreview.address.area}, {activePreview.address.city}
                  </span>
                </p>
                {activePreview.requiresExtraConfirmation ? (
                  <Alert tone="amber" className="py-2">
                    Above {inr(activePreview.highValueThreshold)} — Genie will ask for an extra explicit confirmation before placing
                    this order.
                  </Alert>
                ) : null}
                {activePreview.expiresAt ? (
                  <p className="text-[11px] text-ink-faint">
                    This preview (and its single-use confirmation ID) expires around{' '}
                    {new Date(activePreview.expiresAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}.
                  </p>
                ) : null}
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Button className="flex-1" variant="success" disabled={busy} onClick={() => void send('yes')}>
                    <Check className="h-4 w-4" /> {activePreview.requiresExtraConfirmation ? 'Confirm high-value order' : 'Confirm order'}
                  </Button>
                  <Button variant="outline" disabled={busy} onClick={() => void send('no')}>
                    Cancel
                  </Button>
                </div>
                <p className="text-center text-[11px] text-ink-faint">
                  Placing only happens after the backend issues a fresh confirmation ID for this exact cart and address.
                </p>
              </div>
            </Card>
          ) : null}

          {/* Latest order */}
          {activeOrder ? (
            <Card className="p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-ink">
                  <CheckCircle2 className="h-4 w-4 text-sage" /> {activeOrder.status === 'CANCELLED' ? 'Order cancelled' : 'Latest order'}
                </span>
                <Badge tone={activeOrder.status === 'CANCELLED' ? 'crimson' : activeOrder.status === 'DELIVERED' ? 'sage' : 'sky'}>
                  {activeOrder.statusLabel}
                </Badge>
              </div>
              <p className="mt-1.5 text-xs text-ink-soft">
                <strong className="text-ink">{activeOrder.orderNumber}</strong> · {activeOrder.restaurant.name} ·{' '}
                {activeOrder.itemCount} item{activeOrder.itemCount === 1 ? '' : 's'} · {inr(activeOrder.totals.total)}
              </p>
              {activeOrder.isActive ? (
                <p className="mt-1 inline-flex items-center gap-1 text-xs text-ink-soft">
                  <Clock className="h-3.5 w-3.5" /> ~{activeOrder.remainingMinutes ?? activeOrder.etaMinutes} min remaining
                </p>
              ) : null}
              <div className="mt-3 flex gap-2">
                <Link href="/orders" className="flex-1">
                  <Button variant="outline" size="sm" className="w-full">
                    <History className="h-3.5 w-3.5" /> Track in Orders
                  </Button>
                </Link>
                <Button variant="soft" size="sm" disabled={busy} onClick={() => void send('track my order')}>
                  Track here
                </Button>
              </div>
            </Card>
          ) : null}

          {/* Live cart */}
          <Card className="p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-sm font-bold text-ink">
                <ShoppingBag className="h-4 w-4 text-coral" /> Live cart
              </span>
              {cart && !cart.empty ? <Badge tone="coral">{cart.itemCount} item{cart.itemCount === 1 ? '' : 's'}</Badge> : null}
            </div>
            {!cart || cart.empty ? (
              <p className="mt-2 text-xs text-ink-soft">Your cart is empty. Ask Genie to add something safe.</p>
            ) : (
              <>
                {cart.restaurant ? (
                  <p className="mt-1.5 text-xs text-ink-soft">
                    From <strong className="text-ink">{cart.restaurant.name}</strong>
                    {cart.etaMinutes ? ` · ~${cart.etaMinutes} min` : ''}
                  </p>
                ) : null}
                <ul className="mt-2.5 space-y-1.5 border-t border-dashed border-line pt-2.5">
                  {cart.items.map((it) => (
                    <li key={it.dishId} className="flex items-center justify-between gap-2 text-xs">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <VegMark vegType={it.vegType} />
                        <span className="truncate text-ink">
                          {it.quantity}× {it.name}
                        </span>
                      </span>
                      <span className="shrink-0 font-semibold text-ink">{inr(it.lineTotal)}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-2.5 flex items-center justify-between border-t border-line pt-2 text-sm font-bold text-ink">
                  <span>Total</span>
                  <span>{inr(cart.totals.total)}</span>
                </div>
                {cart.warnings.length > 0 ? (
                  <ul className="mt-2 space-y-1 text-[11px] text-amber">
                    {cart.warnings.map((w, i) => (
                      <li key={`${w.code}-${i}`} className="flex items-start gap-1">
                        <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" /> {w.message}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <Link href="/checkout" className="mt-3 block">
                  <Button variant="outline" size="sm" className="w-full">
                    Review in checkout <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </Link>
              </>
            )}
          </Card>
        </aside>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between text-ink-soft">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function MessageBubble({ m }: { m: ChatMessageView }) {
  if (m.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-ink px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap text-cream">
          {m.text}
        </div>
      </div>
    );
  }

  const stateLabel = m.state ? (AGENT_STATE_LABELS[m.state] ?? m.state) : null;

  return (
    <div className="flex items-start gap-2.5">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-coral-soft text-coral-dark">
        <Sparkles className="h-4 w-4" />
      </span>
      <div className="min-w-0 max-w-[92%] flex-1">
        {/* Tool trace */}
        {m.toolTrace.length > 0 ? (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {m.toolTrace.map((t) => (
              <ToolChip key={t.id} t={t} />
            ))}
          </div>
        ) : null}

        <div className="rounded-2xl rounded-tl-md border border-line bg-white px-4 py-3 shadow-sm">
          {m.text ? (
            <p className="text-sm leading-relaxed whitespace-pre-wrap text-ink">{m.text}</p>
          ) : m.streaming ? (
            <p className="inline-flex items-center gap-2 text-sm text-ink-soft">
              <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> Genie is thinking…
            </p>
          ) : null}

          {m.error ? (
            <p className="mt-2 rounded-lg bg-crimson-soft px-2.5 py-1.5 text-xs text-crimson">{m.error}</p>
          ) : null}

          {/* Inline order card */}
          {m.order ? (
            <div className="mt-3 rounded-xl border border-line bg-cream px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-ink">
                  {m.order.status === 'CANCELLED' ? (
                    <CircleAlert className="h-3.5 w-3.5 text-crimson" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5 text-sage" />
                  )}
                  {m.order.orderNumber} · {m.order.restaurant.name}
                </span>
                <Badge tone={m.order.status === 'CANCELLED' ? 'crimson' : m.order.status === 'DELIVERED' ? 'sage' : 'sky'}>
                  {m.order.statusLabel}
                </Badge>
              </div>
              <p className="mt-1 text-[11px] text-ink-soft">
                {m.order.itemCount} item{m.order.itemCount === 1 ? '' : 's'} · {inr(m.order.totals.total)}
                {m.order.isActive ? ` · ~${m.order.remainingMinutes ?? m.order.etaMinutes} min remaining` : ''}
              </p>
            </div>
          ) : null}

          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-faint">
            {m.streaming ? (
              <span className="inline-flex items-center gap-1 text-coral">
                <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-coral" /> live
              </span>
            ) : null}
            {stateLabel ? <span>{stateLabel}</span> : null}
            {m.toolTrace.length > 0 ? <span>{m.toolTrace.length} tool call{m.toolTrace.length === 1 ? '' : 's'}</span> : null}
            {m.latencyMs !== undefined ? <span>{m.latencyMs} ms</span> : null}
            {m.provider ? <span>{m.provider === 'llm' ? `LLM${m.model ? ` · ${m.model}` : ''}` : 'local planner'}</span> : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function ToolChip({ t }: { t: ToolTrace }) {
  const pending = t.ok === undefined;
  const failed = t.ok === false;
  const args = JSON.stringify(t.arguments ?? {});
  const title = `${t.name}(${args.length > 220 ? `${args.slice(0, 220)}…` : args})${t.error ? ` → ${t.error.message}` : t.summary ? ` → ${t.summary}` : ''}`;
  return (
    <span
      title={title}
      className={cn(
        'inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold',
        pending && 'border-line bg-parchment text-ink-soft',
        failed && 'border-crimson/30 bg-crimson-soft text-crimson',
        t.ok === true && 'border-sage/30 bg-sage-soft text-sage',
      )}
    >
      {pending ? (
        <LoaderCircle className="h-3 w-3 animate-spin" />
      ) : failed ? (
        <X className="h-3 w-3" />
      ) : (
        <Wrench className="h-3 w-3" />
      )}
      {t.name}
      {t.latencyMs !== undefined ? <span className="opacity-70">{t.latencyMs}ms</span> : null}
    </span>
  );
}

export default function GeniePage() {
  return (
    <React.Suspense fallback={<PageLoader label="Waking up Genie…" />}>
      <GenieInner />
    </React.Suspense>
  );
}
