'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  MapPin,
  ReceiptText,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  TriangleAlert,
} from 'lucide-react';
import { useAuth } from '@/components/auth-provider';
import { useCart } from '@/components/cart-provider';
import { Alert, Badge, Button, Card, EmptyState, PageLoader, VegMark } from '@/components/ui';
import { apiFetch } from '@/lib/api';
import {
  allergenLabel,
  dietLabel,
  errorMessage,
  inr,
  type Address,
  type OrderView,
  type PreviewResponse,
} from '@/lib/types';
import { cn } from '@/lib/utils';

export default function CheckoutPage() {
  const router = useRouter();
  const { token, me, ready } = useAuth();
  const { cart, refresh: refreshCart, loading: cartLoading } = useCart();

  const [addresses, setAddresses] = React.useState<Address[]>([]);
  const [addressId, setAddressId] = React.useState<string>('');
  const [budgetInput, setBudgetInput] = React.useState('');
  const [preview, setPreview] = React.useState<PreviewResponse | null>(null);
  const [previewBusy, setPreviewBusy] = React.useState(false);
  const [ackHighValue, setAckHighValue] = React.useState(false);
  const [placing, setPlacing] = React.useState(false);
  const [placedOrder, setPlacedOrder] = React.useState<OrderView | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loaded, setLoaded] = React.useState(false);

  React.useEffect(() => {
    if (ready && !token) router.replace('/auth');
  }, [ready, token, router]);

  React.useEffect(() => {
    if (!token) return;
    (async () => {
      try {
        await refreshCart();
        const res = await apiFetch<{ addresses: Address[] }>('/api/me/addresses', { token });
        const list = res.addresses ?? [];
        setAddresses(list);
        const def = list.find((a) => a.isDefault) ?? list[0];
        if (def) setAddressId(def.id);
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        setLoaded(true);
      }
    })();
  }, [token, refreshCart]);

  const cartTotal = cart?.totals.total ?? 0;
  const cartSubtotal = cart?.totals.subtotal ?? 0;
  const cartRestaurantId = cart?.restaurant?.id ?? null;

  // Any cart change invalidates the current preview (backend also invalidates its confirmation ID).
  React.useEffect(() => {
    setPreview(null);
    setAckHighValue(false);
  }, [cartTotal, cartSubtotal, cartRestaurantId]);

  const requestPreview = async (highValueConfirmation: boolean) => {
    if (!token) return;
    setError(null);
    setPreviewBusy(true);
    try {
      const parsedBudget = budgetInput.trim() === '' ? undefined : Number(budgetInput);
      const res = await apiFetch<PreviewResponse>('/api/orders/preview', {
        method: 'POST',
        token,
        body: {
          ...(addressId ? { addressId } : {}),
          ...(parsedBudget !== undefined && Number.isFinite(parsedBudget) ? { budget: parsedBudget } : {}),
          highValueConfirmation,
        },
      });
      setPreview(res);
      if (!res.requires_extra_confirmation) setAckHighValue(false);
    } catch (e) {
      setPreview(null);
      setError(errorMessage(e));
    } finally {
      setPreviewBusy(false);
    }
  };

  const placeOrder = async () => {
    if (!token || !preview?.confirmation_id) return;
    setError(null);
    setPlacing(true);
    try {
      const res = await apiFetch<{ order: OrderView }>('/api/orders', {
        method: 'POST',
        token,
        body: { confirmationId: preview.confirmation_id },
      });
      setPlacedOrder(res.order);
      setPreview(null);
      void refreshCart();
    } catch (e) {
      setError(errorMessage(e));
      setPreview(null);
    } finally {
      setPlacing(false);
    }
  };

  if (!ready || (token && !me)) return <PageLoader label="Preparing checkout…" />;
  if (!token) return null;
  if (!loaded && cartLoading) return <PageLoader label="Preparing checkout…" />;

  const profile = me!.profile;

  if (placedOrder) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-14 sm:px-6">
        <Card className="p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-sage-soft text-sage">
            <CheckCircle2 className="h-7 w-7" />
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-[-0.03em] text-ink">Order placed!</h1>
          <p className="mt-1 text-sm text-ink-soft">
            <strong className="text-ink">{placedOrder.orderNumber}</strong> at {placedOrder.restaurant.name} · estimated{' '}
            {placedOrder.etaMinutes} min
          </p>
          <div className="mt-5 rounded-2xl border border-line bg-cream p-4 text-left">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-ink">{placedOrder.restaurant.name}</span>
              <Badge tone="sky">{placedOrder.statusLabel}</Badge>
            </div>
            <ul className="mt-2 space-y-1 text-xs text-ink-soft">
              {placedOrder.items.map((it) => (
                <li key={it.dishId} className="flex justify-between">
                  <span>
                    {it.quantity}× {it.name}
                  </span>
                  <span>{inr(it.lineTotal)}</span>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex justify-between border-t border-dashed border-line pt-2 text-sm font-bold text-ink">
              <span>Paid on delivery</span>
              <span>{inr(placedOrder.totals.total)}</span>
            </div>
          </div>
          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Button onClick={() => router.push('/orders')}>
              Track your order <ArrowRight className="h-4 w-4" />
            </Button>
            <Button variant="outline" onClick={() => router.push('/dashboard')}>
              Keep browsing
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (!cart || cart.empty) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
        <EmptyState
          icon={<ShoppingBag className="h-5 w-5" />}
          title="Your cart is empty"
          description="Add something safe from a menu, or ask Genie to plan an order for you."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={() => router.push('/dashboard')}>Browse restaurants</Button>
              <Button variant="outline" onClick={() => router.push('/genie')}>
                <Sparkles className="h-4 w-4 text-coral" /> Ask Genie
              </Button>
            </div>
          }
        />
      </div>
    );
  }

  const parsedBudget = budgetInput.trim() === '' ? undefined : Number(budgetInput);
  const budgetValid = parsedBudget === undefined || (Number.isFinite(parsedBudget) && parsedBudget >= 1 && parsedBudget <= 100000);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <Link href="/dashboard" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft transition hover:text-coral">
        <ArrowLeft className="h-4 w-4" /> Back to discover
      </Link>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold tracking-[0.2em] text-coral uppercase">Checkout</p>
          <h1 className="mt-1 text-3xl font-bold tracking-[-0.03em] text-ink">Review &amp; place your order</h1>
          <p className="mt-1 text-sm text-ink-soft">
            The backend re-validates safety, availability, budget and address right before your order is created.
          </p>
        </div>
        <Badge tone="sage">
          <ShieldCheck className="h-3 w-3" /> {dietLabel(profile.diet)}
          {profile.allergens.length ? ` · no ${profile.allergens.map(allergenLabel).join(', ')}` : ''}
        </Badge>
      </div>

      {error ? (
        <Alert tone="crimson" title="Couldn't continue" className="mt-4">
          {error}
        </Alert>
      ) : null}

      <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_400px]">
        {/* Left: cart, address, budget */}
        <div className="space-y-5">
          <Card className="p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-ink">Your cart</h2>
              {cart.restaurant ? (
                <span className="text-xs text-ink-soft">
                  {cart.restaurant.name}
                  {cart.etaMinutes ? ` · ~${cart.etaMinutes} min` : ''}
                </span>
              ) : null}
            </div>
            <ul className="mt-3 divide-y divide-dashed divide-line">
              {cart.items.map((it) => (
                <li key={it.dishId} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="flex min-w-0 items-start gap-2">
                    <VegMark vegType={it.vegType} className="mt-1" />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-ink">{it.name}</span>
                      <span className="block text-xs text-ink-soft">
                        {it.quantity} × {inr(it.unitPrice)} · {it.spiceLabel}
                      </span>
                    </span>
                  </span>
                  <span className="shrink-0 text-sm font-bold text-ink">{inr(it.lineTotal)}</span>
                </li>
              ))}
            </ul>
            <dl className="mt-2 space-y-1 border-t border-line pt-3 text-sm">
              <div className="flex justify-between text-ink-soft">
                <dt>Subtotal</dt>
                <dd>{inr(cart.totals.subtotal)}</dd>
              </div>
              <div className="flex justify-between text-ink-soft">
                <dt>Delivery fee</dt>
                <dd>{inr(cart.totals.deliveryFee)}</dd>
              </div>
              <div className="flex justify-between text-ink-soft">
                <dt>Packaging fee</dt>
                <dd>{inr(cart.totals.packagingFee)}</dd>
              </div>
              <div className="flex justify-between text-ink-soft">
                <dt>GST (5%)</dt>
                <dd>{inr(cart.totals.tax)}</dd>
              </div>
              <div className="flex justify-between border-t border-line pt-2 text-base font-bold text-ink">
                <dt>Total</dt>
                <dd>{inr(cart.totals.total)}</dd>
              </div>
            </dl>
            {cart.warnings.length > 0 ? (
              <ul className="mt-3 space-y-1 rounded-xl bg-amber-soft px-3 py-2 text-xs text-amber">
                {cart.warnings.map((w, i) => (
                  <li key={`${w.code}-${i}`}>• {w.message}</li>
                ))}
              </ul>
            ) : null}
            <button
              type="button"
              className="mt-3 cursor-pointer text-xs font-semibold text-ink-soft underline-offset-2 hover:text-coral hover:underline"
              onClick={() => router.push('/dashboard')}
            >
              Edit cart in menu
            </button>
          </Card>

          <Card className="p-5">
            <h2 className="flex items-center gap-1.5 text-base font-bold text-ink">
              <MapPin className="h-4 w-4 text-coral" /> Delivery address
            </h2>
            {addresses.length === 0 ? (
              <Alert tone="amber" className="mt-3">
                No saved address yet.{' '}
                <Link href="/profile" className="font-semibold underline">
                  Add one in Profile
                </Link>{' '}
                to place an order.
              </Alert>
            ) : (
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {addresses.map((a) => (
                  <button
                    type="button"
                    key={a.id}
                    onClick={() => {
                      setAddressId(a.id);
                      setPreview(null);
                    }}
                    className={cn(
                      'cursor-pointer rounded-xl border p-3 text-left transition',
                      addressId === a.id ? 'border-coral bg-coral-soft/50 ring-2 ring-coral/15' : 'border-line bg-white hover:border-line-strong',
                    )}
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-ink">{a.label}</span>
                      {a.isDefault ? <Badge tone="sage">Default</Badge> : null}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-ink-soft">
                      {a.line1}, {a.area}, {a.city}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </Card>

          <Card className="p-5">
            <h2 className="text-base font-bold text-ink">Budget for this order</h2>
            <p className="mt-1 text-xs text-ink-soft">
              Optional. An amount you enter here is a <strong className="text-ink">hard cap</strong> on the full order total, including
              fees and taxes — the backend rejects the whole order if it is exceeded. Leave blank and we only flag it against your
              soft profile budget{profile.budget ? ` of ${inr(profile.budget)}` : ''}.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-sm text-ink-soft">₹</span>
              <input
                type="number"
                min={1}
                max={100000}
                step="1"
                value={budgetInput}
                onChange={(e) => {
                  setBudgetInput(e.target.value);
                  setPreview(null);
                }}
                placeholder={profile.budget ? `Soft default: ${profile.budget}` : 'e.g. 400'}
                className="field h-10 w-44"
                aria-label="Explicit budget cap for this order"
              />
              <span className="text-xs text-ink-faint">
                Cart total is {inr(cart.totals.total)} — including delivery, packaging and GST.
              </span>
            </div>
          </Card>
        </div>

        {/* Right: preview & confirm */}
        <div className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          {!preview ? (
            <Card className="p-5">
              <div className="flex items-center gap-2">
                <ReceiptText className="h-4 w-4 text-coral" />
                <h2 className="text-base font-bold text-ink">Step 1 · Preview &amp; safety check</h2>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-soft">
                Asking the backend for an order preview re-checks every dish against your diet and allergies, confirms the restaurant
                is open, applies your budget and issues a single-use confirmation ID bound to this user, cart, total and address.
              </p>
              <Button
                className="mt-4 w-full"
                size="lg"
                disabled={!addressId || !budgetValid || previewBusy}
                loading={previewBusy}
                onClick={() => void requestPreview(false)}
              >
                <ShieldCheck className="h-4 w-4" /> Get order preview
              </Button>
              {!budgetValid ? (
                <p className="mt-2 text-xs text-crimson">Budget must be a number between 1 and 100000.</p>
              ) : null}
              <p className="mt-3 text-[11px] text-ink-faint">
                No confirmation ID, no order: <code className="font-mono">place_order</code> /{' '}
                <code className="font-mono">POST /api/orders</code> refuse calls without one.
              </p>
            </Card>
          ) : preview.requires_extra_confirmation ? (
            <Card className="border-2 border-coral p-5">
              <div className="flex items-center gap-2">
                <TriangleAlert className="h-5 w-5 text-coral" />
                <h2 className="text-base font-bold text-ink">High-value order — extra confirmation needed</h2>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                This order totals <strong className="text-ink">{inr(preview.totals.total)}</strong>, which is above{' '}
                {inr(preview.high_value_threshold)}. For your safety, TWIGGY requires a second, explicit confirmation before it will
                even issue a confirmation ID.
              </p>
              <div className="mt-4 rounded-xl border border-line bg-cream p-3 text-xs text-ink-soft">
                <p className="font-bold text-ink">{preview.restaurant.name}</p>
                <ul className="mt-1.5 space-y-1">
                  {preview.items.map((it) => (
                    <li key={it.dishId} className="flex justify-between">
                      <span>
                        {it.quantity}× {it.name}
                      </span>
                      <span>{inr(it.lineTotal)}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-1.5 flex justify-between border-t border-dashed border-line pt-1.5 text-sm font-bold text-ink">
                  <span>Total</span>
                  <span>{inr(preview.totals.total)}</span>
                </div>
              </div>
              <label className="mt-4 flex cursor-pointer items-start gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={ackHighValue}
                  onChange={(e) => setAckHighValue(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#ff5b2e]"
                />
                <span>
                  I explicitly confirm I want to place this order for{' '}
                  <strong>{inr(preview.totals.total)}</strong>.
                </span>
              </label>
              <div className="mt-4 flex gap-2">
                <Button
                  className="flex-1"
                  variant="dark"
                  disabled={!ackHighValue || previewBusy}
                  loading={previewBusy}
                  onClick={() => void requestPreview(true)}
                >
                  Get confirmation ID
                </Button>
                <Button variant="outline" onClick={() => setPreview(null)}>
                  Back
                </Button>
              </div>
            </Card>
          ) : preview.confirmation_id ? (
            <Card className="border-2 border-ink/80 p-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-sage" />
                  <h2 className="text-base font-bold text-ink">Step 2 · Confirm &amp; place</h2>
                </div>
                <Badge tone="sage">Safety passed</Badge>
              </div>
              <div className="mt-3 rounded-xl border border-line bg-cream p-3 text-xs">
                <p className="font-bold text-ink">{preview.restaurant.name}</p>
                <p className="text-[11px] text-ink-soft">
                  {preview.restaurant.cuisine} · {preview.restaurant.city} · ~{preview.eta_minutes} min · {preview.distance_km.toFixed(1)} km
                </p>
                <ul className="mt-2 space-y-1">
                  {preview.items.map((it) => (
                    <li key={it.dishId} className="flex items-center justify-between gap-2">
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
                <dl className="mt-2 space-y-0.5 border-t border-dashed border-line pt-2 text-ink-soft">
                  <div className="flex justify-between">
                    <dt>Subtotal</dt>
                    <dd>{inr(preview.totals.subtotal)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>Delivery + packaging</dt>
                    <dd>
                      {inr(preview.totals.deliveryFee)} + {inr(preview.totals.packagingFee)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>GST (5%)</dt>
                    <dd>{inr(preview.totals.tax)}</dd>
                  </div>
                  <div className="flex justify-between border-t border-line pt-1.5 text-base font-bold text-ink">
                    <dt>Total</dt>
                    <dd>{inr(preview.totals.total)}</dd>
                  </div>
                </dl>
              </div>
              <div className="mt-3 flex items-start gap-1.5 rounded-xl bg-parchment px-3 py-2 text-[11px] text-ink-soft">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  <strong className="text-ink">{preview.address.label}</strong>: {preview.address.line1}, {preview.address.area},{' '}
                  {preview.address.city}
                </span>
              </div>
              {preview.budget.requested !== null ? (
                <p className="mt-2 text-[11px] text-sage">
                  Within your hard budget cap of {inr(preview.budget.requested)}.
                </p>
              ) : preview.budget.profile_default !== null && preview.budget.within_budget === false ? (
                <p className="mt-2 flex items-start gap-1 text-[11px] text-amber">
                  <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" />
                  Above your soft profile budget of {inr(preview.budget.profile_default)} — that&apos;s a heads-up, not a block.
                </p>
              ) : null}
              <p className="mt-2 flex items-center gap-1 text-[11px] text-ink-faint">
                <Clock className="h-3 w-3" />
                Confirmation ID is single-use, bound to this exact cart and address, and expires{' '}
                {preview.expires_at
                  ? `around ${new Date(preview.expires_at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`
                  : 'in about 5 minutes'}
                .
              </p>
              <div className="mt-4 flex flex-col gap-2">
                <Button size="lg" variant="success" loading={placing} disabled={placing} onClick={() => void placeOrder()}>
                  {!placing ? <CheckCircle2 className="h-4 w-4" /> : null} Place order · {inr(preview.totals.total)}
                </Button>
                <Button
                  variant="outline"
                  disabled={placing || previewBusy}
                  onClick={() => {
                    setPreview(null);
                    void requestPreview(preview.high_value);
                  }}
                >
                  <RefreshCw className="h-3.5 w-3.5" /> {preview.high_value ? 'Re-preview (new confirmation ID)' : 'Refresh preview'}
                </Button>
              </div>
            </Card>
          ) : (
            <Card className="p-5">
              <p className="text-sm text-ink-soft">Unexpected preview state. Please refresh the preview.</p>
              <Button className="mt-3 w-full" onClick={() => void requestPreview(false)}>
                Retry preview
              </Button>
            </Card>
          )}

          <Alert tone="sky" className="text-xs">
            Payment is cash-on-delivery in this demo. Orders placed here appear in{' '}
            <Link href="/orders" className="font-semibold underline">
              Orders
            </Link>{' '}
            and progress automatically when the simulator is enabled.
          </Alert>
        </div>
      </div>
    </div>
  );
}
