'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, MapPin, ShieldCheck, Sparkles } from 'lucide-react';
import { useAuth } from '@/components/auth-provider';
import { Alert, Button, Card, PageLoader } from '@/components/ui';
import { apiFetch } from '@/lib/api';
import { ALLERGENS, CITIES, DIETS, errorMessage, type Allergen, type Diet, type MeView } from '@/lib/types';
import { cn } from '@/lib/utils';

export default function OnboardingPage() {
  const router = useRouter();
  const { token, me, ready, refresh } = useAuth();
  const [name, setName] = React.useState('');
  const [diet, setDiet] = React.useState<Diet>('veg');
  const [allergens, setAllergens] = React.useState<Allergen[]>([]);
  const [city, setCity] = React.useState('Bengaluru');
  const [line1, setLine1] = React.useState('');
  const [area, setArea] = React.useState('');
  const [budget, setBudget] = React.useState('400');
  const [hydrated, setHydrated] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!ready) return;
    if (!token) {
      router.replace('/auth');
      return;
    }
    if (me && !hydrated) {
      setName(me.name);
      setDiet(me.profile.diet);
      setAllergens(me.profile.allergens);
      setCity(me.profile.city);
      setBudget(me.profile.budget ? String(me.profile.budget) : '');
      setHydrated(true);
    }
  }, [ready, token, me, hydrated, router]);

  if (!ready || (token && !me)) return <PageLoader label="Loading your profile…" />;

  const hasAddress = (me?.addresses?.length ?? 0) > 0;

  const toggleAllergen = (a: Allergen) => setAllergens((p) => (p.includes(a) ? p.filter((x) => x !== a) : [...p, a]));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!hasAddress && (line1.trim().length < 3 || area.trim().length < 2)) {
      setError('Add your delivery address (house/street and area) so we know where to deliver.');
      return;
    }
    setBusy(true);
    try {
      const parsed = budget.trim() === '' ? null : Number(budget);
      await apiFetch<MeView>('/api/me', {
        method: 'PATCH',
        token,
        body: {
          ...(name.trim() ? { name: name.trim() } : {}),
          diet,
          allergens,
          city,
          budget: parsed !== null && Number.isFinite(parsed) ? parsed : null,
        },
      });
      if (!hasAddress) {
        await apiFetch<{ address: unknown }>('/api/me/addresses', {
          method: 'POST',
          token,
          body: { label: 'Home', line1: line1.trim(), area: area.trim(), city },
        });
      }
      await refresh();
      router.push('/dashboard');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-10 sm:px-6 sm:py-14">
      <div className="mb-6 text-center">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-coral-soft px-3 py-1 text-xs font-bold text-coral-dark">
          Step 2 of 2 · Your food profile
        </span>
        <h1 className="mt-3 text-3xl font-bold tracking-[-0.03em] text-ink">Let&apos;s make every order safe for you</h1>
        <p className="mt-2 text-sm text-ink-soft">
          These preferences are enforced by the backend on menus, cart and checkout. You can change them any time in Profile.
        </p>
      </div>

      <Card className="p-6 sm:p-8">
        <form onSubmit={save} className="space-y-6">
          {error ? <Alert tone="crimson">{error}</Alert> : null}

          <div>
            <label className="field-label" htmlFor="ob-name">
              Display name
            </label>
            <input id="ob-name" className="field" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Your name" />
          </div>

          <div>
            <span className="field-label">Dietary preference</span>
            <div className="grid gap-2 sm:grid-cols-2">
              {DIETS.map((d) => (
                <button
                  type="button"
                  key={d.value}
                  onClick={() => setDiet(d.value)}
                  className={cn(
                    'cursor-pointer rounded-xl border p-3.5 text-left transition',
                    diet === d.value ? 'border-coral bg-coral-soft/60 ring-2 ring-coral/20' : 'border-line bg-white hover:border-line-strong',
                  )}
                >
                  <p className={cn('text-sm font-bold', diet === d.value ? 'text-coral-dark' : 'text-ink')}>{d.label}</p>
                  <p className="mt-0.5 text-xs text-ink-soft">{d.hint}</p>
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="field-label">Allergens (strict — dishes with these are blocked)</span>
            <div className="flex flex-wrap gap-2">
              {ALLERGENS.map((a) => {
                const on = allergens.includes(a.value);
                return (
                  <button
                    type="button"
                    key={a.value}
                    onClick={() => toggleAllergen(a.value)}
                    className={cn(
                      'cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-semibold transition',
                      on ? 'border-crimson bg-crimson-soft text-crimson' : 'border-line bg-white text-ink-soft hover:border-line-strong',
                    )}
                  >
                    {on ? '✓ ' : ''}
                    {a.label}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 flex items-center gap-1.5 text-[11px] text-ink-faint">
              <ShieldCheck className="h-3.5 w-3.5 text-sage" /> Dishes with missing allergen data are blocked for allergic users —
              we fail closed.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="field-label" htmlFor="ob-city">
                Delivery city
              </label>
              <div className="relative">
                <MapPin className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink-faint" />
                <select id="ob-city" className="field pl-9" value={city} onChange={(e) => setCity(e.target.value)}>
                  {CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="field-label" htmlFor="ob-budget">
                Usual budget per order (optional)
              </label>
              <input
                id="ob-budget"
                type="number"
                min={50}
                max={100000}
                className="field"
                placeholder="e.g. 400"
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
              />
              <p className="mt-1 text-[11px] text-ink-faint">A soft default — explicit budgets you state are hard caps.</p>
            </div>
          </div>

          {!hasAddress ? (
            <div className="rounded-xl border border-line bg-cream/60 p-4">
              <p className="text-sm font-bold text-ink">Delivery address</p>
              <p className="mt-0.5 mb-3 text-xs text-ink-soft">
                We need a delivery address before items can be added to your cart. It becomes your default address — you can add more in Profile.
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="field-label" htmlFor="ob-line1">
                    Flat / house no. &amp; street
                  </label>
                  <input
                    id="ob-line1"
                    className="field"
                    value={line1}
                    onChange={(e) => setLine1(e.target.value)}
                    maxLength={160}
                    placeholder="e.g. 12, Anna Salai"
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="ob-area">
                    Area / locality
                  </label>
                  <input
                    id="ob-area"
                    className="field"
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    maxLength={80}
                    placeholder="e.g. T. Nagar"
                  />
                </div>
              </div>
            </div>
          ) : null}

          <Button type="submit" size="lg" className="w-full" loading={busy}>
            {!busy ? <Sparkles className="h-4 w-4" /> : null} Save profile &amp; start ordering <ArrowRight className="h-4 w-4" />
          </Button>
        </form>
      </Card>
    </div>
  );
}
