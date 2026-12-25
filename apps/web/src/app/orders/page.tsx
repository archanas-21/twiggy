'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Check,
  Clock,
  History,
  MapPin,
  ReceiptText,
  RefreshCw,
  Sparkles,
  Store,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { useAuth } from '@/components/auth-provider';
import { Alert, Badge, Button, Card, EmptyState, PageLoader, Tabs, VegMark } from '@/components/ui';
import { API_URL, apiFetch } from '@/lib/api';
import { errorMessage, formatTime, inr, timeAgo, type OrderView, type OrdersResponse } from '@/lib/types';
import { cn } from '@/lib/utils';

type Filter = 'all' | 'active' | 'past';

const STATUS_TONE: Record<string, 'sky' | 'sage' | 'amber' | 'coral' | 'crimson' | 'neutral'> = {
  PLACED: 'amber',
  ACCEPTED: 'sky',
  PREPARING: 'coral',
  OUT_FOR_DELIVERY: 'sky',
  DELIVERED: 'sage',
  CANCELLED: 'crimson',
};

export default function OrdersPage() {
  const router = useRouter();
  const { token, me, ready } = useAuth();

  const [filter, setFilter] = React.useState<Filter>('all');
  const [data, setData] = React.useState<OrdersResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [cancellingRef, setCancellingRef] = React.useState<string | null>(null);
  const [cancelReason, setCancelReason] = React.useState('');
  const [cancelBusy, setCancelBusy] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (ready && !token) router.replace('/auth');
  }, [ready, token, router]);

  const load = React.useCallback(
    async (opts: { silent?: boolean } = {}) => {
      if (!token) return;
      if (!opts.silent) setLoading(true);
      try {
        const res = await apiFetch<OrdersResponse>(`/api/orders?filter=${filter}`, { token });
        setData(res);
        setError(null);
      } catch (e) {
        if (!opts.silent) setError(errorMessage(e));
      } finally {
        if (!opts.silent) setLoading(false);
      }
    },
    [token, filter],
  );

  React.useEffect(() => {
    void load();
  }, [load]);

  // Live updates: open an SSE stream per active order using a short-lived ticket
  // (POST /api/orders/:id/stream-ticket) so the long-lived JWT never appears in a URL.
  const activeKey = (data?.active ?? []).map((o) => o.id).join(',');
  React.useEffect(() => {
    if (!token || !activeKey) return;
    const ids = activeKey.split(',');
    const sources: EventSource[] = [];
    const timers: ReturnType<typeof setTimeout>[] = [];
    const finished = new Set<string>();
    let cancelled = false;

    const open = async (id: string) => {
      if (cancelled || finished.has(id)) return;
      try {
        const res = await apiFetch<{ ticket: string }>(`/api/orders/${encodeURIComponent(id)}/stream-ticket`, { method: 'POST', token });
        if (cancelled || finished.has(id)) return;
        const es = new EventSource(`${API_URL}/api/orders/${encodeURIComponent(id)}/stream?ticket=${encodeURIComponent(res.ticket)}`);
        sources.push(es);
        es.addEventListener('status', (ev) => {
          try {
            const payload = JSON.parse((ev as MessageEvent).data) as { order?: { isActive?: boolean } };
            if (payload.order && payload.order.isActive === false) {
              finished.add(id);
              es.close();
            }
          } catch {
            // ignore malformed event; the list refresh below still happens
          }
          void load({ silent: true });
        });
        es.onerror = () => {
          // Tickets are short-lived — reconnect with a fresh one unless the order already finished.
          es.close();
          if (!cancelled && !finished.has(id)) {
            timers.push(setTimeout(() => void open(id), 3000));
          }
        };
      } catch {
        if (!cancelled) timers.push(setTimeout(() => void open(id), 5000));
      }
    };

    for (const id of ids) void open(id);
    return () => {
      cancelled = true;
      for (const t of timers) clearTimeout(t);
      for (const es of sources) es.close();
    };
  }, [token, activeKey, load]);

  const submitCancel = async (ref: string) => {
    if (!token) return;
    setActionError(null);
    setCancelBusy(true);
    try {
      const reason = cancelReason.trim();
      const res = await apiFetch<{ order: OrderView; message: string }>(
        `/api/orders/${encodeURIComponent(ref)}/cancel`,
        { method: 'POST', token, body: reason ? { reason } : {} },
      );
      setNotice(res.message || `Order ${res.order.orderNumber} cancelled.`);
      setCancellingRef(null);
      setCancelReason('');
      await load({ silent: true });
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setCancelBusy(false);
    }
  };

  if (!ready || (token && !me)) return <PageLoader label="Loading your orders…" />;
  if (!token) return null;

  const list = !data ? [] : filter === 'active' ? data.active : filter === 'past' ? data.past : data.orders;

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-bold tracking-[0.2em] text-coral uppercase">Orders</p>
          <h1 className="mt-1 text-3xl font-bold tracking-[-0.03em] text-ink">Your orders</h1>
          <p className="mt-1 text-sm text-ink-soft">Follow active orders live, review past ones, or cancel while the kitchen hasn&apos;t started.</p>
        </div>
        <div className="flex items-center gap-2">
          <Tabs
            value={filter}
            onChange={(v) => setFilter(v as Filter)}
            tabs={[
              { value: 'all', label: `All${data ? ` · ${data.orders.length}` : ''}` },
              { value: 'active', label: `Active${data ? ` · ${data.active.length}` : ''}` },
              { value: 'past', label: `Past${data ? ` · ${data.past.length}` : ''}` },
            ]}
          />
          <Button variant="outline" size="icon" onClick={() => void load()} aria-label="Refresh orders" title="Refresh">
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {error ? (
        <Alert tone="crimson" title="Couldn't load orders" className="mt-4">
          {error}
        </Alert>
      ) : null}
      {actionError ? (
        <Alert tone="crimson" className="mt-4">
          {actionError}
        </Alert>
      ) : null}
      {notice ? (
        <Alert tone="sage" className="mt-4">
          {notice}
        </Alert>
      ) : null}

      {loading && !data ? (
        <div className="mt-6 space-y-4">
          {[0, 1].map((i) => (
            <div key={i} className="surface h-48 animate-pulse bg-white/70" />
          ))}
        </div>
      ) : list.length === 0 ? (
        <div className="mt-8">
          <EmptyState
            icon={<ReceiptText className="h-5 w-5" />}
            title={filter === 'active' ? 'No active orders' : filter === 'past' ? 'No past orders yet' : 'No orders yet'}
            description="When you place an order — from checkout or by chatting with Genie — it will show up here with live tracking."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button onClick={() => router.push('/dashboard')}>
                  <Store className="h-4 w-4" /> Browse restaurants
                </Button>
                <Button variant="outline" onClick={() => router.push('/genie')}>
                  <Sparkles className="h-4 w-4 text-coral" /> Ask Genie
                </Button>
              </div>
            }
          />
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          {list.map((o) => (
            <OrderCard
              key={o.id}
              o={o}
              cancelling={cancellingRef === o.id}
              cancelReason={cancelReason}
              cancelBusy={cancelBusy}
              onAskCancel={() => {
                setCancellingRef(o.id);
                setCancelReason('');
                setActionError(null);
                setNotice(null);
              }}
              onReasonChange={setCancelReason}
              onKeep={() => {
                setCancellingRef(null);
                setCancelReason('');
              }}
              onConfirmCancel={() => void submitCancel(o.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function OrderCard({
  o,
  cancelling,
  cancelReason,
  cancelBusy,
  onAskCancel,
  onReasonChange,
  onKeep,
  onConfirmCancel,
}: {
  o: OrderView;
  cancelling: boolean;
  cancelReason: string;
  cancelBusy: boolean;
  onAskCancel: () => void;
  onReasonChange: (v: string) => void;
  onKeep: () => void;
  onConfirmCancel: () => void;
}) {
  const [expanded, setExpanded] = React.useState(o.isActive);
  return (
    <Card className={cn('overflow-hidden', o.isActive && 'border-coral/40')}>
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line bg-cream/60 px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/restaurants/${o.restaurant.id}`} className="truncate text-base font-bold text-ink hover:text-coral-dark">
              {o.restaurant.name}
            </Link>
            <Badge tone={STATUS_TONE[o.status] ?? 'neutral'}>{o.statusLabel}</Badge>
            {o.isActive ? (
              <Badge tone="sage">
                <span className="mr-0.5 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-sage" /> Live
              </Badge>
            ) : null}
          </div>
          <p className="mt-1 text-xs text-ink-soft">
            <span className="font-mono font-semibold text-ink">{o.orderNumber}</span> · placed {timeAgo(o.placedAt)} at{' '}
            {formatTime(o.placedAt)} · {o.restaurant.cuisine} · {o.restaurant.city}
          </p>
        </div>
        <div className="text-right">
          <p className="text-lg font-bold text-ink">{inr(o.totals.total)}</p>
          <p className="text-[11px] text-ink-soft">
            {o.itemCount} item{o.itemCount === 1 ? '' : 's'}
          </p>
        </div>
      </div>

      {/* Timeline */}
      <div className="px-4 pt-4 sm:px-5">
        {o.status === 'CANCELLED' && o.cancelReason ? (
          <Alert tone="crimson" className="mb-3 py-2">
            Cancelled{o.cancelledAt ? ` at ${formatTime(o.cancelledAt)}` : ''}: {o.cancelReason}
          </Alert>
        ) : null}
        <ol className="flex flex-wrap items-center gap-x-1 gap-y-2">
          {o.timeline.map((step, i) => {
            const cancelledStep = step.status === 'CANCELLED';
            return (
              <li key={step.status} className="flex items-center gap-1">
                <div className="flex items-center gap-1.5">
                  <span
                    className={cn(
                      'flex h-5 w-5 items-center justify-center rounded-full border text-[10px] font-bold',
                      step.done
                        ? cancelledStep
                          ? 'border-crimson bg-crimson text-white'
                          : 'border-sage bg-sage text-white'
                        : step.current
                          ? 'border-coral bg-coral-soft text-coral-dark'
                          : 'border-line-strong bg-white text-ink-faint',
                    )}
                  >
                    {step.done ? cancelledStep ? <X className="h-3 w-3" /> : <Check className="h-3 w-3" /> : i + 1}
                  </span>
                  <span
                    className={cn(
                      'text-xs',
                      step.current ? 'font-bold text-ink' : step.done ? 'font-semibold text-ink-soft' : 'text-ink-faint',
                    )}
                  >
                    {step.label}
                    {step.at ? <span className="ml-1 text-[10px] font-normal text-ink-faint">{formatTime(step.at)}</span> : null}
                  </span>
                </div>
                {i < o.timeline.length - 1 ? <span className="mx-1 hidden h-px w-4 bg-line-strong sm:block" /> : null}
              </li>
            );
          })}
        </ol>
        {o.isActive ? (
          <p className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-sky-soft px-3 py-1 text-xs font-semibold text-sky">
            <Clock className="h-3.5 w-3.5" />
            Arriving in ~{o.remainingMinutes ?? o.etaMinutes} min · ETA {formatTime(o.estimatedDeliveryAt)}
          </p>
        ) : o.status === 'DELIVERED' ? (
          <p className="mt-2.5 text-xs text-ink-soft">Delivered {o.deliveredAt ? formatTime(o.deliveredAt) : ''}</p>
        ) : null}
      </div>

      {/* Items */}
      <div className="px-4 py-4 sm:px-5">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="mb-2 cursor-pointer text-xs font-semibold text-ink-soft hover:text-coral"
        >
          {expanded ? 'Hide items & bill' : `Show ${o.itemCount} item${o.itemCount === 1 ? '' : 's'} & bill`}
        </button>
        {expanded ? (
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_260px]">
            <div>
              <ul className="space-y-1.5">
                {o.items.map((it) => (
                  <li key={it.dishId} className="flex items-center justify-between gap-2 text-sm">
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
              <p className="mt-3 flex items-start gap-1.5 text-xs text-ink-soft">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  <strong className="text-ink">{o.address.label}</strong>: {o.address.line}, {o.address.city}
                </span>
              </p>
            </div>
            <dl className="space-y-1 rounded-xl bg-cream/70 p-3 text-xs">
              <div className="flex justify-between text-ink-soft">
                <dt>Subtotal</dt>
                <dd>{inr(o.totals.subtotal)}</dd>
              </div>
              <div className="flex justify-between text-ink-soft">
                <dt>Delivery</dt>
                <dd>{inr(o.totals.deliveryFee)}</dd>
              </div>
              <div className="flex justify-between text-ink-soft">
                <dt>Packaging</dt>
                <dd>{inr(o.totals.packagingFee)}</dd>
              </div>
              <div className="flex justify-between text-ink-soft">
                <dt>GST (5%)</dt>
                <dd>{inr(o.totals.tax)}</dd>
              </div>
              <div className="flex justify-between border-t border-line pt-1.5 text-sm font-bold text-ink">
                <dt>Total</dt>
                <dd>{inr(o.totals.total)}</dd>
              </div>
            </dl>
          </div>
        ) : null}
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 sm:px-5">
        {cancelling ? (
          <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center">
            <input
              className="field h-9 flex-1 py-1.5 text-xs"
              placeholder="Reason (optional) — e.g. ordered by mistake"
              value={cancelReason}
              maxLength={300}
              onChange={(e) => onReasonChange(e.target.value)}
            />
            <div className="flex gap-2">
              <Button size="sm" variant="danger" loading={cancelBusy} onClick={onConfirmCancel}>
                Confirm cancel
              </Button>
              <Button size="sm" variant="outline" disabled={cancelBusy} onClick={onKeep}>
                Keep order
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              <Link href={`/restaurants/${o.restaurant.id}`}>
                <Button size="sm" variant="outline">
                  <UtensilsCrossed className="h-3.5 w-3.5" /> View restaurant
                </Button>
              </Link>
              <Link href="/genie">
                <Button size="sm" variant="ghost">
                  <Sparkles className="h-3.5 w-3.5 text-coral" /> Ask Genie about this
                </Button>
              </Link>
            </div>
            <div className="flex items-center gap-2">
              {o.canCancel ? (
                <Button size="sm" variant="outline" className="text-crimson hover:border-crimson/40" onClick={onAskCancel}>
                  Cancel order
                </Button>
              ) : null}
              {!o.isActive && o.status === 'DELIVERED' ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-sage">
                  <History className="h-3.5 w-3.5" /> Completed <ArrowRight className="h-3.5 w-3.5" />
                </span>
              ) : null}
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
