'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Clock,
  Flame,
  MapPin,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Store,
  UtensilsCrossed,
} from 'lucide-react';
import { useAuth } from '@/components/auth-provider';
import { useCart } from '@/components/cart-provider';
import { Alert, Badge, Button, Card, EmptyState, PageLoader, SafetyPill, SectionHeading, VegMark } from '@/components/ui';
import { apiFetch } from '@/lib/api';
import {
  CITIES,
  allergenLabel,
  dietLabel,
  errorMessage,
  inr,
  type DishListItem,
  type RestaurantListResponse,
  type RestaurantSummary,
} from '@/lib/types';
import { cn } from '@/lib/utils';

const CUISINES = ['Biryani', 'North Indian', 'South Indian', 'Chinese', 'Street Food', 'Desserts', 'Seafood', 'Healthy'];

interface DishListResponse {
  total: number;
  count: number;
  items: DishListItem[];
}

export default function DashboardPage() {
  const router = useRouter();
  const { token, me, ready } = useAuth();
  const { addItem, mutating, openPanel } = useCart();

  const [query, setQuery] = React.useState('');
  const [debouncedQuery, setDebouncedQuery] = React.useState('');
  const [city, setCity] = React.useState<string>('');
  const [cuisine, setCuisine] = React.useState('');
  const [vegOnly, setVegOnly] = React.useState(false);
  const [openNow, setOpenNow] = React.useState(true);
  const [minRating, setMinRating] = React.useState('');
  const [maxEta, setMaxEta] = React.useState('');
  const [sortBy, setSortBy] = React.useState('rating');

  const [data, setData] = React.useState<RestaurantListResponse | null>(null);
  const [dishes, setDishes] = React.useState<DishListItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [actionMsg, setActionMsg] = React.useState<{ tone: 'crimson' | 'sage'; text: string } | null>(null);
  const [addingId, setAddingId] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (ready && !token) router.replace('/auth');
  }, [ready, token, router]);

  React.useEffect(() => {
    if (me?.profile.city && !city) setCity(me.profile.city);
  }, [me, city]);

  React.useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  const activeCity = city || me?.profile.city || 'Bengaluru';

  React.useEffect(() => {
    if (!token) return;
    const ac = new AbortController();
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        params.set('city', activeCity);
        params.set('limit', '50');
        if (debouncedQuery) params.set('query', debouncedQuery);
        if (cuisine) params.set('cuisine', cuisine);
        if (vegOnly) params.set('vegOnly', 'true');
        if (openNow) params.set('openNow', 'true');
        if (minRating) params.set('minRating', minRating);
        if (maxEta) params.set('maxEtaMinutes', maxEta);
        params.set('sortBy', debouncedQuery ? 'relevance' : sortBy);
        const res = await apiFetch<RestaurantListResponse>(`/api/restaurants?${params.toString()}`, {
          token,
          signal: ac.signal,
        });
        setData(res);
      } catch (e) {
        if ((e as { name?: string })?.name !== 'AbortError') setError(errorMessage(e));
      } finally {
        if (!ac.signal.aborted) setLoading(false);
      }
    })();
    return () => ac.abort();
  }, [token, activeCity, debouncedQuery, cuisine, vegOnly, openNow, minRating, maxEta, sortBy]);

  React.useEffect(() => {
    if (!token) return;
    const ac = new AbortController();
    (async () => {
      try {
        const params = new URLSearchParams({ city: activeCity, safeOnly: 'true', limit: '8', sortBy: 'rating' });
        const res = await apiFetch<DishListResponse>(`/api/dishes?${params.toString()}`, { token, signal: ac.signal });
        setDishes(res.items);
      } catch {
        // featured dishes are best-effort
      }
    })();
    return () => ac.abort();
  }, [token, activeCity]);

  const onQuickAdd = async (dish: DishListItem) => {
    setActionMsg(null);
    setAddingId(dish.id);
    try {
      await addItem(dish.id, { quantity: 1 });
    } catch (e) {
      setActionMsg({ tone: 'crimson', text: errorMessage(e) });
    } finally {
      setAddingId(null);
    }
  };

  if (!ready || (token && !me)) return <PageLoader label="Setting the table…" />;
  if (!token) return null;

  const allergens = me?.profile.allergens ?? [];
  const firstName = (me?.name ?? 'there').split(' ')[0];

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      {/* Greeting */}
      <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-[11px] font-bold tracking-[0.2em] text-coral uppercase">Discover</p>
          <h1 className="mt-1 text-3xl font-bold tracking-[-0.03em] text-ink sm:text-4xl">Hey {firstName}, what&apos;s cooking?</h1>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Badge tone="sage">
              <ShieldCheck className="h-3 w-3" /> {dietLabel(me?.profile.diet ?? 'veg')}
            </Badge>
            {allergens.length > 0 ? (
              <Badge tone="crimson">Avoids: {allergens.map(allergenLabel).join(', ')}</Badge>
            ) : (
              <Badge tone="neutral">No allergies set</Badge>
            )}
            <Badge tone="outline">
              <MapPin className="h-3 w-3" /> {me?.profile.city}
            </Badge>
            {me?.profile.budget ? <Badge tone="amber">Usual budget {inr(me.profile.budget)}</Badge> : null}
          </div>
        </div>
        <button
          type="button"
          onClick={() => router.push('/genie')}
          className="group relative flex cursor-pointer items-center gap-3 overflow-hidden rounded-xl bg-ink px-5 py-4 text-left text-cream shadow-lift transition hover:bg-ink/95"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-coral text-white">
            <Sparkles className="h-5 w-5" />
          </span>
          <span>
            <span className="block text-sm font-bold">Ask Genie instead</span>
            <span className="block text-xs text-cream/65">&ldquo;Order a chilli paneer under ₹400&rdquo;</span>
          </span>
          <ArrowRight className="ml-2 h-4 w-4 text-cream/60 transition group-hover:translate-x-1" />
        </button>
      </div>

      {/* Filters */}
      {me && me.addresses.length === 0 ? (
        <Alert tone="amber" className="mt-6" title="Add a delivery address to start ordering">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>Items can only be added to your cart once we know where to deliver them.</span>
            <Button size="sm" variant="dark" onClick={() => router.push('/profile')}>
              <MapPin className="h-3.5 w-3.5" /> Add delivery address
            </Button>
          </div>
        </Alert>
      ) : null}

      <Card className="mt-7 p-4 sm:p-5">
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-3 md:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink-faint" />
              <input
                className="field pl-10"
                placeholder="Search restaurants or dishes — try “biryani”, “dosa”, “paneer”…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search restaurants or dishes"
              />
            </div>
            <select className="field md:w-40" value={city} onChange={(e) => setCity(e.target.value)} aria-label="City">
              {CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select className="field md:w-44" value={cuisine} onChange={(e) => setCuisine(e.target.value)} aria-label="Cuisine">
              <option value="">All cuisines</option>
              {CUISINES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setVegOnly((v) => !v)}
              className={cn(
                'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition',
                vegOnly ? 'border-sage bg-sage-soft text-sage' : 'border-line bg-white text-ink-soft hover:border-line-strong',
              )}
            >
              <UtensilsCrossed className="h-3.5 w-3.5" /> Pure veg only
            </button>
            <button
              type="button"
              onClick={() => setOpenNow((v) => !v)}
              className={cn(
                'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition',
                openNow ? 'border-ink bg-ink text-cream' : 'border-line bg-white text-ink-soft hover:border-line-strong',
              )}
            >
              <Clock className="h-3.5 w-3.5" /> Open now
            </button>
            <select className="field h-9 w-auto py-1 text-xs" value={minRating} onChange={(e) => setMinRating(e.target.value)} aria-label="Minimum rating">
              <option value="">Any rating</option>
              <option value="4">4.0★ & above</option>
              <option value="4.3">4.3★ & above</option>
              <option value="4.5">4.5★ & above</option>
            </select>
            <select className="field h-9 w-auto py-1 text-xs" value={maxEta} onChange={(e) => setMaxEta(e.target.value)} aria-label="Maximum ETA">
              <option value="">Any ETA</option>
              <option value="30">Under 30 min</option>
              <option value="45">Under 45 min</option>
              <option value="60">Under 60 min</option>
            </select>
            <div className="ml-auto flex items-center gap-2">
              <span className="hidden text-xs text-ink-faint sm:inline">Sort</span>
              <select className="field h-9 w-auto py-1 text-xs" value={sortBy} onChange={(e) => setSortBy(e.target.value)} aria-label="Sort by">
                <option value="rating">Top rated</option>
                <option value="eta">Fastest</option>
                <option value="price">Most affordable</option>
              </select>
            </div>
          </div>
        </div>
      </Card>

      {actionMsg ? (
        <Alert tone={actionMsg.tone} className="mt-4">
          {actionMsg.text}
        </Alert>
      ) : null}
      {error ? (
        <Alert tone="crimson" title="Couldn't load restaurants" className="mt-4">
          {error}
        </Alert>
      ) : null}

      {/* Safe picks */}
      {dishes.length > 0 ? (
        <section className="mt-10">
          <SectionHeading
            eyebrow="Safe picks"
            title={
              <span className="flex items-center gap-2">
                Certified for your profile <ShieldCheck className="h-5 w-5 text-sage" />
              </span>
            }
            subtitle={`Only dishes that passed the backend checks for ${dietLabel(me?.profile.diet ?? 'veg')}${allergens.length ? ` and avoid ${allergens.map(allergenLabel).join(', ')}` : ''}.`}
          />
          <div className="scroll-thin -mx-4 flex gap-4 overflow-x-auto px-4 pb-3 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-4">
            {dishes.map((d) => (
              <div key={d.id} className="surface flex w-[270px] shrink-0 flex-col p-4 sm:w-auto">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <VegMark vegType={d.vegType} className="mt-1" />
                    <div>
                      <p className="text-sm leading-snug font-bold text-ink">{d.name}</p>
                      <Link
                        href={`/restaurants/${d.restaurant.id}`}
                        className="mt-0.5 block text-xs text-ink-soft transition hover:text-coral"
                      >
                        {d.restaurant.name} · {d.restaurant.cuisine}
                      </Link>
                    </div>
                  </div>
                  <SafetyPill safe={d.safe} blockedReasons={d.blockedReasons} warnings={d.warnings} compact />
                </div>
                <div className="mt-3 flex items-center gap-3 text-xs text-ink-soft">
                  <span className="inline-flex items-center gap-1">
                    <Star className="h-3.5 w-3.5 fill-amber text-amber" /> {d.rating.toFixed(1)}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" /> ~{d.etaMinutes} min
                  </span>
                  {d.spiceLevel >= 3 ? (
                    <span className="inline-flex items-center gap-0.5 text-coral">
                      <Flame className="h-3.5 w-3.5" /> {d.spiceLabel}
                    </span>
                  ) : (
                    <span>{d.spiceLabel}</span>
                  )}
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-dashed border-line pt-3">
                  <span className="text-base font-bold text-ink">{inr(d.price)}</span>
                  <Button
                    size="sm"
                    variant={d.safe ? 'primary' : 'outline'}
                    disabled={!d.safe || mutating || addingId === d.id}
                    loading={addingId === d.id}
                    onClick={() => onQuickAdd(d)}
                  >
                    {!addingId ? <Plus className="h-3.5 w-3.5" /> : null} Add
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Restaurants */}
      <section className="mt-10">
        <SectionHeading
          eyebrow="Restaurants"
          title={
            data ? (
              `${data.total} restaurant${data.total === 1 ? '' : 's'} in ${activeCity}`
            ) : (
              `Restaurants in ${activeCity}`
            )
          }
          subtitle={
            data
              ? `ETA = prep time + travel time at 20 km/h + 3 min handling. ${data.filters.openNow ? 'Showing open restaurants only.' : 'Showing open and closed restaurants.'}`
              : undefined
          }
        />
        {loading && !data ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="surface h-56 animate-pulse bg-white/70" />
            ))}
          </div>
        ) : data && data.items.length === 0 ? (
          <EmptyState
            icon={<Store className="h-5 w-5" />}
            title="No restaurants match those filters"
            description="Try clearing the cuisine filter, turning off “Open now”, or asking Genie to find something for you."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button
                  variant="outline"
                  onClick={() => {
                    setCuisine('');
                    setQuery('');
                    setOpenNow(false);
                    setVegOnly(false);
                    setMinRating('');
                    setMaxEta('');
                  }}
                >
                  Clear filters
                </Button>
                <Button onClick={() => router.push('/genie')}>
                  <Sparkles className="h-4 w-4" /> Ask Genie
                </Button>
              </div>
            }
          />
        ) : (
          <div className={cn('grid gap-4 transition-opacity sm:grid-cols-2 lg:grid-cols-3', loading ? 'opacity-60' : 'opacity-100')}>
            {data?.items.map((r) => <RestaurantCard key={r.id} r={r} query={debouncedQuery} />)}
          </div>
        )}
      </section>
    </div>
  );
}

function RestaurantCard({ r, query }: { r: RestaurantSummary; query: string }) {
  return (
    <Link
      href={`/restaurants/${r.id}`}
      className="surface group flex flex-col overflow-hidden transition hover:-translate-y-0.5 hover:border-coral/40 hover:shadow-lift"
    >
      <div className="relative flex h-28 items-end justify-between overflow-hidden bg-gradient-to-br from-parchment via-cream to-coral-soft p-4">
        <div className="grain absolute inset-0 opacity-60" />
        <span className="font-display relative text-5xl leading-none font-bold text-ink/10 select-none">{r.name.slice(0, 2)}</span>
        <div className="relative flex flex-col items-end gap-1">
          {r.isOpen ? (
            <Badge tone="sage">Open · {r.openHours}</Badge>
          ) : (
            <Badge tone="crimson">Closed · {r.openHours}</Badge>
          )}
        </div>
      </div>
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-[15px] font-bold text-ink transition group-hover:text-coral-dark">{r.name}</p>
            <p className="mt-0.5 text-xs text-ink-soft">
              {r.cuisine} · {r.city}
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-sage px-2 py-0.5 text-xs font-bold text-white">
            {r.rating.toFixed(1)} <Star className="h-3 w-3 fill-white" />
          </span>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-soft">
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3.5 w-3.5" /> ~{r.etaMinutes} min
          </span>
          <span>{inr(r.priceRange.min)}–{inr(r.priceRange.max)}</span>
          <span>{r.distanceKm.toFixed(1)} km</span>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {r.vegFriendly ? <Badge tone="sage">Veg-friendly</Badge> : null}
          {r.hasJainOptions ? <Badge tone="sky">Jain options</Badge> : null}
        </div>
        {query && r.matchedDishes && r.matchedDishes.length > 0 ? (
          <div className="mt-3 rounded-xl bg-cream p-2.5">
            <p className="text-[10px] font-bold tracking-wider text-ink-faint uppercase">Matched dishes</p>
            <ul className="mt-1 space-y-1">
              {r.matchedDishes.slice(0, 3).map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <VegMark vegType={d.vegType} />
                    <span className="truncate text-ink">{d.name}</span>
                  </span>
                  <span className="shrink-0 font-semibold text-ink">{inr(d.price)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : r.topDishes && r.topDishes.length > 0 ? (
          <p className="mt-3 line-clamp-1 text-xs text-ink-soft">
            Try: {r.topDishes.map((d) => d.name).join(' · ')}
          </p>
        ) : null}
        <div className="mt-auto flex items-center justify-between pt-4">
          <span className="text-xs text-ink-faint">{r.dishCount} dishes</span>
          <span className="inline-flex items-center gap-1 text-xs font-bold text-coral">
            View menu <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
          </span>
        </div>
      </div>
    </Link>
  );
}
