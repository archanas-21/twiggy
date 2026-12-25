'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Minus, Plus, ShoppingBag, Sparkles, Trash2, X } from 'lucide-react';
import { useCart } from '@/components/cart-provider';
import { Alert, Badge, Button, EmptyState, VegMark } from '@/components/ui';
import { errorMessage, inr } from '@/lib/utils';

export function CartPanel() {
  const router = useRouter();
  const { cart, panelOpen, closePanel, updateItem, removeItem, clear, mutating } = useCart();
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!panelOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closePanel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [panelOpen, closePanel]);

  if (!panelOpen) return null;

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label="Close cart"
        onClick={closePanel}
        className="absolute inset-0 cursor-pointer bg-ink/35 backdrop-blur-[2px]"
      />
      <aside className="animate-fade-up relative flex h-full w-full max-w-md flex-col border-l border-line bg-cream shadow-lift">
        <div className="flex items-center justify-between border-b border-line bg-white px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-coral-soft text-coral">
              <ShoppingBag className="h-4.5 w-4.5" />
            </span>
            <div>
              <p className="text-sm font-bold text-ink">Your cart</p>
              <p className="text-xs text-ink-soft">
                {cart && cart.restaurant ? cart.restaurant.name : 'Empty for now'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closePanel}
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-ink-soft transition hover:bg-parchment hover:text-ink"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="scroll-thin flex-1 overflow-y-auto px-5 py-5">
          {error ? (
            <Alert tone="crimson" className="mb-4">
              {error}
            </Alert>
          ) : null}

          {!cart || cart.empty ? (
            <EmptyState
              icon={<ShoppingBag className="h-5 w-5" />}
              title="Your cart is empty"
              description="Browse restaurants or ask Genie to find something that fits your diet, allergies and budget."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      closePanel();
                      router.push('/dashboard');
                    }}
                  >
                    Browse restaurants
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      closePanel();
                      router.push('/genie');
                    }}
                  >
                    <Sparkles className="h-3.5 w-3.5" /> Ask Genie
                  </Button>
                </div>
              }
            />
          ) : (
            <div className="space-y-3">
              {cart.restaurant && !cart.restaurant.isOpen ? (
                <Alert tone="amber" title="Restaurant is currently closed">
                  You can review items, but ordering is blocked until it reopens.
                </Alert>
              ) : null}
              {cart.warnings.map((w) => (
                <Alert key={w.code} tone="amber">
                  {w.message}
                </Alert>
              ))}

              {cart.items.map((item) => (
                <div key={item.dishId} className="surface flex gap-3 p-3.5">
                  <VegMark vegType={item.vegType} className="mt-1" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm leading-snug font-semibold text-ink">{item.name}</p>
                      <button
                        type="button"
                        disabled={mutating}
                        onClick={() => run(() => removeItem(item.dishId))}
                        className="cursor-pointer rounded-md p-1 text-ink-faint transition hover:bg-crimson-soft hover:text-crimson disabled:opacity-50"
                        aria-label={`Remove ${item.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <p className="mt-0.5 text-xs text-ink-soft">
                      {inr(item.unitPrice)} each · {item.spiceLabel}
                    </p>
                    <div className="mt-2.5 flex items-center justify-between">
                      <div className="inline-flex items-center rounded-lg border border-line bg-cream">
                        <button
                          type="button"
                          disabled={mutating}
                          onClick={() => run(() => updateItem(item.dishId, item.quantity - 1))}
                          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-ink-soft transition hover:text-coral disabled:opacity-50"
                          aria-label="Decrease quantity"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-6 text-center text-sm font-bold">{item.quantity}</span>
                        <button
                          type="button"
                          disabled={mutating}
                          onClick={() => run(() => updateItem(item.dishId, Math.min(20, item.quantity + 1)))}
                          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-ink-soft transition hover:text-coral disabled:opacity-50"
                          aria-label="Increase quantity"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <p className="text-sm font-bold text-ink">{inr(item.lineTotal)}</p>
                    </div>
                  </div>
                </div>
              ))}

              <div className="flex items-center justify-between px-1 pt-1">
                <button
                  type="button"
                  disabled={mutating}
                  onClick={() => run(() => clear())}
                  className="cursor-pointer text-xs font-semibold text-ink-soft underline-offset-2 transition hover:text-crimson hover:underline disabled:opacity-50"
                >
                  Clear cart
                </button>
                {cart.etaMinutes ? (
                  <Badge tone="outline">ETA ~{cart.etaMinutes} min</Badge>
                ) : null}
              </div>
            </div>
          )}
        </div>

        {cart && !cart.empty ? (
          <div className="border-t border-line bg-white px-5 py-4">
            <div className="space-y-1.5 text-sm">
              <Row label="Subtotal" value={inr(cart.totals.subtotal)} />
              <Row label="Delivery fee" value={inr(cart.totals.deliveryFee)} />
              <Row label="Packaging fee" value={inr(cart.totals.packagingFee)} />
              <Row label="GST (5%)" value={inr(cart.totals.tax)} />
              <div className="mt-2 flex items-center justify-between border-t border-dashed border-line pt-2.5 text-base font-bold text-ink">
                <span>Total</span>
                <span>{inr(cart.totals.total)}</span>
              </div>
            </div>
            {cart.profile.budget && cart.totals.total > cart.profile.budget ? (
              <p className="mt-2 text-xs text-amber">
                Above your usual budget of {inr(cart.profile.budget)}. We won&apos;t change it — order only if you&apos;re happy.
              </p>
            ) : null}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  closePanel();
                  router.push('/genie');
                }}
              >
                <Sparkles className="h-4 w-4" /> Ask Genie
              </Button>
              <Button
                onClick={() => {
                  closePanel();
                  router.push('/checkout');
                }}
              >
                Review &amp; order
              </Button>
            </div>
          </div>
        ) : null}
      </aside>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between text-ink-soft">
      <span>{label}</span>
      <span className="font-medium text-ink">{value}</span>
    </div>
  );
}
