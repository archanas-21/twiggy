'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Clock,
  Flame,
  MapPin,
  Plus,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Store,
  UtensilsCrossed,
} from 'lucide-react';
import { useAuth } from '@/components/auth-provider';
import { useCart } from '@/components/cart-provider';
import { Alert, Badge, Button, Card, EmptyState, PageLoader, SafetyPill, VegMark } from '@/components/ui';
import { apiFetch } from '@/lib/api';
import { allergenLabel, dietLabel, errorMessage, inr, type DishView, type MenuResponse } from '@/lib/types';
import { cn, formatTime } from '@/lib/utils';

export function RestaurantMenu({ id }: { id: string }) {
  const router = useRouter();
  const { token, me, ready } = useAuth();
  const { cart, addItem, mutating, openPanel } = useCart();

  const [menu, setMenu] = React.useState<MenuResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [category, setCategory] = React.useState('All');
  const [safeOnly, setSafeOnly] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [addingId, setAddingId] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [conflictDish, setConflictDish] = React.useState<string | null>(null);
  const [addedId, setAddedId] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (ready && !token) router.replace('/auth');
  }, [ready, token, router]);

  const load = React.useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<MenuResponse>(`/api/restaurants/${encodeURIComponent(id)}/menu`, { token });
      setMenu(res);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [token, id]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const onAdd = async (dish: DishView, clearCart = false) => {
    setActionError(null);
    setConflictDish(null);
    setAddingId(dish.id);
    try {
      await addItem(dish.id, { quantity: 1, clearCart });
      setAddedId(dish.id);
      setTimeout(() => setAddedId((v) => (v === dish.id ? null : v)), 1500);
    } catch (e) {
      const msg = errorMessage(e);
      const code = (e as { code?: string })?.code;
      if (code === 'CART_RESTAURANT_CONFLICT') setConflictDish(dish.id);
      setActionError(msg);
    } finally {
      setAddingId(null);
    }
  };

  if (!ready || (token && !me && loading)) return <PageLoader label="Loading menu…" />;
  if (!token) return null;
  if (loading && !menu) return <PageLoader label="Loading menu…" />;

  if (error && !menu) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <EmptyState
          icon={<Store className="h-5 w-5" />}
          title="We couldn't open this menu"
          description={error}
          action={
            <Button variant="outline" onClick={() => router.push('/dashboard')}>
              <ArrowLeft className="h-4 w-4" /> Back to discover
            </Button>
          }
        />
      </div>
    );
  }
  if (!menu) return null;

  const r = menu.restaurant;
  const q = query.trim().toLowerCase();
  const dishes = menu.dishes.filter((d) => {
    if (category !== 'All' && d.category !== category) return false;
    if (safeOnly && !d.safe) return false;
    if (q && !d.name.toLowerCase().includes(q) && !d.category.toLowerCase().includes(q)) return false;
    return true;
  });
  const cartHere = cart?.restaurant?.id === r.id && !cart.empty;
  const otherCart = Boolean(cart && !cart.empty && cart.restaurant && cart.restaurant.id !== r.id);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <Link href="/dashboard" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft transition hover:text-coral">
        <ArrowLeft className="h-4 w-4" /> Back to discover
      </Link>

      {/* Header */}
      <Card className="mt-4 overflow-hidden">
        <div className="relative overflow-hidden bg-gradient-to-br from-parchment via-cream to-coral-soft px-6 py-7 sm:px-8">
          <div className="grain absolute inset-0 opacity-60" />
          <div className="relative flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                {r.isOpen ? <Badge tone="sage">Open now</Badge> : <Badge tone="crimson">Currently closed</Badge>}
                <Badge tone="outline">{r.cuisine}</Badge>
                {r.vegFriendly ? <Badge tone="sage">Veg-friendly</Badge> : null}
                {r.hasJainOptions ? <Badge tone="sky">Jain options</Badge> : null}
              </div>
              <h1 className="mt-3 text-3xl font-bold tracking-[-0.03em] text-ink sm:text-4xl">{r.name}</h1>
              <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-ink-soft">{r.description}</p>
              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-ink-soft">
                <span className="inline-flex items-center gap-1 font-semibold text-ink">
                  <Star className="h-4 w-4 fill-amber text-amber" /> {r.rating.toFixed(1)}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-4 w-4" /> ~{r.etaMinutes} min
                </span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-4 w-4" /> {r.distanceKm.toFixed(1)} km · {r.city}
                </span>
                <span className="inline-flex items-center gap-1">
                  <UtensilsCrossed className="h-4 w-4" /> {inr(r.priceRange.min)}–{inr(r.priceRange.max)}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Store className="h-4 w-4" /> {r.openHours}
                </span>
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-stretch gap-2 sm:items-end">
              <Button onClick={() => router.push('/genie')} className="sm:w-auto">
                <Sparkles className="h-4 w-4" /> Order via Genie
              </Button>
              {cart && !cart.empty ? (
                <Button variant="outline" onClick={openPanel}>
                  <ShoppingBag className="h-4 w-4" /> Cart · {cart.itemCount} item{cart.itemCount === 1 ? '' : 's'}
                </Button>
              ) : null}
            </div>
          </div>
        </div>

        {/* Safety constraints strip */}
        <div className="flex flex-col gap-3 border-t border-line bg-white px-6 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-sage-soft px-3 py-1.5 font-bold text-sage">
              <ShieldCheck className="h-3.5 w-3.5" /> Checked for {dietLabel(menu.userConstraints.diet)}
            </span>
            {menu.userConstraints.allergens.length > 0 ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-crimson-soft px-3 py-1.5 font-bold text-crimson">
                Avoiding {menu.userConstraints.allergens.map(allergenLabel).join(', ')}
              </span>
            ) : (
              <span className="rounded-full bg-parchment px-3 py-1.5 text-ink-soft">No allergies on your profile</span>
            )}
            <span className="text-ink-soft">
              <strong className="text-ink">{menu.safeDishCount}</strong> of {menu.dishCount} dishes are safe for you
            </span>
          </div>
          <span className="text-[11px] text-ink-faint">Safety is evaluated live by the backend for your profile.</span>
        </div>
      </Card>

      {!r.isOpen ? (
        <Alert tone="amber" title="This restaurant is closed right now" className="mt-5">
          You can browse the menu, but adding items and placing orders is blocked until {r.openHours}.
        </Alert>
      ) : null}
      {otherCart && cart?.restaurant ? (
        <Alert tone="amber" title={`Your cart has items from ${cart.restaurant.name}`} className="mt-5">
          TWIGGY keeps one restaurant per cart. Adding a dish here will ask you to replace your current cart.
        </Alert>
      ) : null}

      {/* Menu controls */}
      <div className="mt-7 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="scroll-thin -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0">
          {['All', ...menu.categories].map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCategory(c)}
              className={cn(
                'shrink-0 cursor-pointer rounded-full border px-4 py-1.5 text-xs font-bold transition',
                category === c ? 'border-ink bg-ink text-cream' : 'border-line bg-white text-ink-soft hover:border-line-strong',
              )}
            >
              {c}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <div className="relative flex-1 lg:w-56">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink-faint" />
            <input
              className="field h-9 py-1.5 pl-9 text-xs"
              placeholder="Search this menu"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <button
            type="button"
            onClick={() => setSafeOnly((v) => !v)}
            className={cn(
              'inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold transition',
              safeOnly ? 'border-sage bg-sage-soft text-sage' : 'border-line bg-white text-ink-soft hover:border-line-strong',
            )}
          >
            <ShieldCheck className="h-3.5 w-3.5" /> Safe only
          </button>
        </div>
      </div>

      {actionError ? (
        <Alert tone="crimson" className="mt-4">
          <p>{actionError}</p>
          {actionError.toLowerCase().includes('delivery address') ? (
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="dark" onClick={() => router.push('/profile')}>
                Add delivery address
              </Button>
            </div>
          ) : null}
          {conflictDish ? (
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="dark"
                loading={addingId === conflictDish}
                onClick={() => {
                  const d = dishes.find((x) => x.id === conflictDish);
                  if (d) void onAdd(d, true);
                }}
              >
                Replace cart with {cart?.restaurant?.name ?? 'current'} items removed
              </Button>
              <Button size="sm" variant="outline" onClick={() => setActionError(null)}>
                Keep my current cart
              </Button>
            </div>
          ) : null}
        </Alert>
      ) : null}

      {/* Dishes */}
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        {dishes.length === 0 ? (
          <div className="lg:col-span-2">
            <EmptyState
              icon={<UtensilsCrossed className="h-5 w-5" />}
              title="No dishes match"
              description={safeOnly ? 'No safe dishes in this slice — try turning off “Safe only” or another category.' : 'Try a different category or search term.'}
            />
          </div>
        ) : (
          dishes.map((d) => {
            const inCart = cartHere ? (cart?.items.find((i) => i.dishId === d.id)?.quantity ?? 0) : 0;
            return (
              <Card key={d.id} className={cn('flex flex-col p-4 sm:p-5', !d.safe && 'bg-cream/70')}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <VegMark vegType={d.vegType} className="mt-1" />
                    <div className="min-w-0">
                      <h3 className="text-[15px] leading-snug font-bold text-ink">{d.name}</h3>
                      <p className="mt-0.5 text-xs text-ink-soft">
                        {d.category} · {d.spiceLabel}
                        {d.jainFriendly ? ' · Jain-friendly' : ''}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-soft">
                        <span className="inline-flex items-center gap-1">
                          <Star className="h-3 w-3 fill-amber text-amber" /> {d.rating.toFixed(1)}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" /> ~{d.etaMinutes} min
                        </span>
                        {d.spiceLevel >= 3 ? (
                          <span className="inline-flex items-center gap-0.5 text-coral">
                            <Flame className="h-3 w-3" /> {d.spiceLabel}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-lg font-bold text-ink">{inr(d.price)}</p>
                    {!d.available ? <Badge tone="crimson" className="mt-1">Unavailable</Badge> : null}
                  </div>
                </div>

                {/* Allergen metadata */}
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {d.allergenInfoStatus === 'known' ? (
                    d.allergens && d.allergens.length > 0 ? (
                      d.allergens.map((a) => (
                        <Badge key={a} tone="amber">
                          Contains {allergenLabel(a)}
                        </Badge>
                      ))
                    ) : (
                      <Badge tone="neutral">No major allergens listed</Badge>
                    )
                  ) : (
                    <Badge tone="amber">Allergen info unknown</Badge>
                  )}
                  {d.crossContamination.map((a) => (
                    <Badge key={`cross-${a}`} tone="outline">
                      May contain traces of {allergenLabel(a)}
                    </Badge>
                  ))}
                </div>

                {/* Safety verdict */}
                <div className="mt-3 rounded-xl border border-line bg-cream/70 p-3">
                  <SafetyPill safe={d.safe} blockedReasons={d.blockedReasons} warnings={d.warnings} />
                  {!d.safe ? (
                    <ul className="mt-2 space-y-1 text-xs text-crimson">
                      {d.blockedReasons.map((br, i) => (
                        <li key={`${br.code}-${i}`}>• {br.message}</li>
                      ))}
                    </ul>
                  ) : d.warnings.length > 0 ? (
                    <ul className="mt-2 space-y-1 text-xs text-amber">
                      {d.warnings.map((w, i) => (
                        <li key={`${w.code}-${i}`}>• {w.message}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>

                <div className="mt-3 flex items-center justify-between gap-2 pt-1">
                  {d.safe ? (
                    <span className="text-[11px] text-ink-faint">
                      {inCart > 0 ? `${inCart} in your cart` : 'Passed diet + allergen checks'}
                    </span>
                  ) : (
                    <span className="text-[11px] font-semibold text-crimson">Blocked for your profile — cannot be added</span>
                  )}
                  <Button
                    size="sm"
                    disabled={!d.safe || !d.available || mutating || addingId === d.id}
                    loading={addingId === d.id}
                    variant={addedId === d.id ? 'success' : 'primary'}
                    onClick={() => onAdd(d)}
                  >
                    {addedId === d.id ? 'Added ✓' : (
                      <>
                        <Plus className="h-3.5 w-3.5" /> {inCart > 0 ? `Add another (${inCart})` : 'Add to cart'}
                      </>
                    )}
                  </Button>
                </div>
              </Card>
            );
          })
        )}
      </div>

      <p className="mt-8 text-center text-xs text-ink-faint">
        Menu last fetched {formatTime(new Date().toISOString())} · Dish IDs are real dataset rows; safety flags are computed per user.
      </p>
    </div>
  );
}
