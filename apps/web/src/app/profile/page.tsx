'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  Brain,
  Check,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Save,
  ShieldCheck,
  Star,
  Trash2,
  UserRound,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '@/components/auth-provider';
import { Alert, Badge, Button, Card, PageLoader } from '@/components/ui';
import { apiFetch } from '@/lib/api';
import {
  ALLERGENS,
  CITIES,
  DIETS,
  allergenLabel,
  dietLabel,
  errorMessage,
  inr,
  timeAgo,
  type Address,
  type Allergen,
  type Diet,
  type MemoryResponse,
  type MeView,
} from '@/lib/types';
import { cn } from '@/lib/utils';

interface AddressForm {
  id: string | null;
  label: string;
  line1: string;
  area: string;
  city: string;
  instructions: string;
}

const EMPTY_ADDRESS: AddressForm = { id: null, label: 'Home', line1: '', area: '', city: 'Bengaluru', instructions: '' };

export default function ProfilePage() {
  const router = useRouter();
  const { token, me, ready, refresh } = useAuth();

  // Profile form
  const [name, setName] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [diet, setDiet] = React.useState<Diet>('veg');
  const [allergens, setAllergens] = React.useState<Allergen[]>([]);
  const [city, setCity] = React.useState('Bengaluru');
  const [budget, setBudget] = React.useState('');
  const [spice, setSpice] = React.useState('');
  const [hydrated, setHydrated] = React.useState(false);
  const [savingProfile, setSavingProfile] = React.useState(false);
  const [profileMsg, setProfileMsg] = React.useState<{ tone: 'sage' | 'crimson'; text: string } | null>(null);

  // Addresses
  const [addresses, setAddresses] = React.useState<Address[]>([]);
  const [addrForm, setAddrForm] = React.useState<AddressForm | null>(null);
  const [addrBusy, setAddrBusy] = React.useState(false);
  const [addrError, setAddrError] = React.useState<string | null>(null);

  // Memory
  const [memory, setMemory] = React.useState<MemoryResponse | null>(null);
  const [memoryBusy, setMemoryBusy] = React.useState(false);
  const [memoryError, setMemoryError] = React.useState<string | null>(null);
  const [memoryNotice, setMemoryNotice] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (ready && !token) router.replace('/auth');
  }, [ready, token, router]);

  React.useEffect(() => {
    if (me && !hydrated) {
      setName(me.name);
      setPhone(me.profile.phone ?? '');
      setDiet(me.profile.diet);
      setAllergens(me.profile.allergens);
      setCity(me.profile.city);
      setBudget(me.profile.budget ? String(me.profile.budget) : '');
      setSpice(me.profile.spicePreference ?? '');
      setHydrated(true);
    }
  }, [me, hydrated]);

  const loadAddresses = React.useCallback(async () => {
    if (!token) return;
    try {
      const res = await apiFetch<{ addresses: Address[] }>('/api/me/addresses', { token });
      setAddresses(res.addresses ?? []);
    } catch {
      // best-effort; me.addresses is the fallback
    }
  }, [token]);

  const loadMemory = React.useCallback(async () => {
    if (!token) return;
    try {
      const res = await apiFetch<MemoryResponse>('/api/me/memory', { token });
      setMemory(res);
    } catch (e) {
      setMemoryError(errorMessage(e));
    }
  }, [token]);

  React.useEffect(() => {
    if (!token) return;
    setAddresses(me?.addresses ?? []);
    void loadAddresses();
    void loadMemory();
  }, [token, me?.id, loadAddresses, loadMemory]);

  const toggleAllergen = (a: Allergen) => setAllergens((p) => (p.includes(a) ? p.filter((x) => x !== a) : [...p, a]));

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);
    setSavingProfile(true);
    try {
      const parsedBudget = budget.trim() === '' ? null : Number(budget);
      await apiFetch<MeView>('/api/me', {
        method: 'PATCH',
        token,
        body: {
          ...(name.trim() ? { name: name.trim() } : {}),
          phone: phone.trim() ? phone.trim() : null,
          diet,
          allergens,
          city,
          budget: parsedBudget !== null && Number.isFinite(parsedBudget) ? parsedBudget : null,
          spicePreference: spice ? (spice as 'mild' | 'medium' | 'spicy') : null,
        },
      });
      await refresh();
      setProfileMsg({ tone: 'sage', text: 'Profile saved. Every menu, cart and order check now uses these constraints.' });
    } catch (err) {
      setProfileMsg({ tone: 'crimson', text: errorMessage(err) });
    } finally {
      setSavingProfile(false);
    }
  };

  const saveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addrForm || !token) return;
    setAddrError(null);
    setAddrBusy(true);
    try {
      const payload = {
        label: addrForm.label.trim() || 'Home',
        line1: addrForm.line1.trim(),
        area: addrForm.area.trim(),
        city: addrForm.city,
        instructions: addrForm.instructions.trim() ? addrForm.instructions.trim() : null,
      };
      if (addrForm.id) {
        await apiFetch<{ address: Address }>(`/api/me/addresses/${encodeURIComponent(addrForm.id)}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
      } else {
        await apiFetch<{ address: Address }>('/api/me/addresses', { method: 'POST', token, body: payload });
      }
      setAddrForm(null);
      await loadAddresses();
      await refresh();
    } catch (err) {
      setAddrError(errorMessage(err));
    } finally {
      setAddrBusy(false);
    }
  };

  const deleteAddress = async (id: string) => {
    if (!token) return;
    setAddrError(null);
    setAddrBusy(true);
    try {
      const res = await apiFetch<{ addresses: Address[] }>(`/api/me/addresses/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        token,
      });
      setAddresses(res.addresses ?? []);
      await refresh();
    } catch (err) {
      setAddrError(errorMessage(err));
    } finally {
      setAddrBusy(false);
    }
  };

  const setDefaultAddress = async (id: string) => {
    if (!token) return;
    setAddrError(null);
    setAddrBusy(true);
    try {
      const res = await apiFetch<{ addresses: Address[] }>(`/api/me/addresses/${encodeURIComponent(id)}/default`, {
        method: 'POST',
        token,
      });
      setAddresses(res.addresses ?? []);
      await refresh();
    } catch (err) {
      setAddrError(errorMessage(err));
    } finally {
      setAddrBusy(false);
    }
  };

  const deleteMemory = async () => {
    if (!token) return;
    setMemoryError(null);
    setMemoryNotice(null);
    setMemoryBusy(true);
    try {
      await apiFetch<{ deleted: boolean }>('/api/me/memory', { method: 'DELETE', token });
      setMemoryNotice('Preference memory deleted. It will be rebuilt only from future orders.');
      await loadMemory();
      await refresh();
    } catch (err) {
      setMemoryError(errorMessage(err));
    } finally {
      setMemoryBusy(false);
    }
  };

  if (!ready || (token && !me)) return <PageLoader label="Loading your profile…" />;
  if (!token || !me) return null;

  const m = memory?.data;
  const hasMemory = Boolean(memory?.enabled && m && (m.orderCount ?? 0) > 0);
  const cityOptions = CITIES.includes(city) ? CITIES : [city, ...CITIES];

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <p className="text-[11px] font-bold tracking-[0.2em] text-coral uppercase">Profile</p>
      <h1 className="mt-1 text-3xl font-bold tracking-[-0.03em] text-ink">Your food profile</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink-soft">
        These constraints are enforced by the backend on every restaurant list, menu, cart add, preview, order and Genie turn. They are
        never relaxed by chat or by the AI model.
      </p>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          {/* Profile form */}
          <Card className="p-5 sm:p-6">
            <div className="flex items-center gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-coral-soft text-coral-dark">
                <UserRound className="h-4 w-4" />
              </span>
              <h2 className="text-base font-bold text-ink">Diet, allergies &amp; preferences</h2>
            </div>

            <form onSubmit={saveProfile} className="mt-5 space-y-5">
              {profileMsg ? <Alert tone={profileMsg.tone}>{profileMsg.text}</Alert> : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="field-label" htmlFor="pf-name">
                    Display name
                  </label>
                  <input id="pf-name" className="field" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
                </div>
                <div>
                  <label className="field-label" htmlFor="pf-phone">
                    Phone (optional)
                  </label>
                  <div className="relative">
                    <Phone className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink-faint" />
                    <input
                      id="pf-phone"
                      className="field pl-9"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      maxLength={20}
                      placeholder="+91 98xxxxxx00"
                    />
                  </div>
                </div>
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
                        'cursor-pointer rounded-xl border p-3 text-left transition',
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
                <span className="field-label">Allergens — strict, dishes with these are blocked</span>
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
                  <ShieldCheck className="h-3.5 w-3.5 text-sage" /> Dishes with unknown allergen data are blocked (fail closed).
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="field-label" htmlFor="pf-city">
                    City
                  </label>
                  <select id="pf-city" className="field" value={city} onChange={(e) => setCity(e.target.value)}>
                    {cityOptions.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label" htmlFor="pf-budget">
                    Usual budget (soft)
                  </label>
                  <input
                    id="pf-budget"
                    type="number"
                    min={50}
                    max={100000}
                    className="field"
                    placeholder="e.g. 400"
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="pf-spice">
                    Spice preference
                  </label>
                  <select id="pf-spice" className="field" value={spice} onChange={(e) => setSpice(e.target.value)}>
                    <option value="">No preference</option>
                    <option value="mild">Mild</option>
                    <option value="medium">Medium</option>
                    <option value="spicy">Spicy</option>
                  </select>
                </div>
              </div>
              <p className="text-[11px] text-ink-faint">
                Your usual budget is a soft default for suggestions. An explicit budget you state in a request is a hard cap on the full
                order total.
              </p>

              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" loading={savingProfile}>
                  {!savingProfile ? <Save className="h-4 w-4" /> : null} Save profile
                </Button>
                <span className="inline-flex items-center gap-1 text-xs text-ink-faint">
                  <Wallet className="h-3.5 w-3.5" /> {dietLabel(diet)}
                  {allergens.length ? ` · avoids ${allergens.map(allergenLabel).join(', ')}` : ' · no allergies'}
                </span>
              </div>
            </form>
          </Card>

          {/* Addresses */}
          <Card className="p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-soft text-sky">
                  <MapPin className="h-4 w-4" />
                </span>
                <h2 className="text-base font-bold text-ink">Delivery addresses</h2>
              </div>
              {!addrForm ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setAddrError(null);
                    setAddrForm({ ...EMPTY_ADDRESS, city: city || 'Bengaluru' });
                  }}
                >
                  <Plus className="h-3.5 w-3.5" /> Add address
                </Button>
              ) : null}
            </div>

            {addrError ? (
              <Alert tone="crimson" className="mt-3">
                {addrError}
              </Alert>
            ) : null}

            {addrForm ? (
              <form onSubmit={saveAddress} className="mt-4 space-y-3 rounded-2xl border border-line bg-cream/60 p-4">
                <p className="text-sm font-bold text-ink">{addrForm.id ? 'Edit address' : 'New address'}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="field-label" htmlFor="ad-label">
                      Label
                    </label>
                    <input
                      id="ad-label"
                      className="field"
                      value={addrForm.label}
                      maxLength={30}
                      required
                      onChange={(e) => setAddrForm({ ...addrForm, label: e.target.value })}
                      placeholder="Home / Work"
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="ad-city">
                      City
                    </label>
                    <select
                      id="ad-city"
                      className="field"
                      value={addrForm.city}
                      onChange={(e) => setAddrForm({ ...addrForm, city: e.target.value })}
                    >
                      {(CITIES.includes(addrForm.city) ? CITIES : [addrForm.city, ...CITIES]).map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="field-label" htmlFor="ad-line1">
                    Flat / house / street
                  </label>
                  <input
                    id="ad-line1"
                    className="field"
                    value={addrForm.line1}
                    minLength={3}
                    maxLength={160}
                    required
                    onChange={(e) => setAddrForm({ ...addrForm, line1: e.target.value })}
                    placeholder="Flat 402, Lakeview Residency, 12th Main"
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="field-label" htmlFor="ad-area">
                      Area / locality
                    </label>
                    <input
                      id="ad-area"
                      className="field"
                      value={addrForm.area}
                      minLength={2}
                      maxLength={80}
                      required
                      onChange={(e) => setAddrForm({ ...addrForm, area: e.target.value })}
                      placeholder="Indiranagar"
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="ad-instr">
                      Delivery instructions (optional)
                    </label>
                    <input
                      id="ad-instr"
                      className="field"
                      value={addrForm.instructions}
                      maxLength={200}
                      onChange={(e) => setAddrForm({ ...addrForm, instructions: e.target.value })}
                      placeholder="Gate code, landmark…"
                    />
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button type="submit" size="sm" loading={addrBusy}>
                    <Check className="h-3.5 w-3.5" /> {addrForm.id ? 'Save changes' : 'Add address'}
                  </Button>
                  <Button type="button" size="sm" variant="outline" disabled={addrBusy} onClick={() => setAddrForm(null)}>
                    Cancel
                  </Button>
                </div>
              </form>
            ) : null}

            <div className="mt-4 space-y-3">
              {addresses.length === 0 && !addrForm ? (
                <p className="rounded-xl border border-dashed border-line-strong px-4 py-6 text-center text-sm text-ink-soft">
                  No saved addresses yet. Add one so orders know where to deliver.
                </p>
              ) : (
                addresses.map((a) => (
                  <div key={a.id} className="flex flex-col justify-between gap-3 rounded-2xl border border-line bg-white p-4 sm:flex-row sm:items-center">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-ink">{a.label}</span>
                        {a.isDefault ? (
                          <Badge tone="sage">
                            <Star className="h-3 w-3" /> Default
                          </Badge>
                        ) : null}
                        <Badge tone="outline">{a.city}</Badge>
                      </div>
                      <p className="mt-1 text-xs text-ink-soft">
                        {a.line1}, {a.area}, {a.city}
                      </p>
                      {a.instructions ? <p className="mt-0.5 text-[11px] text-ink-faint">Note: {a.instructions}</p> : null}
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-1.5">
                      {!a.isDefault ? (
                        <Button size="sm" variant="ghost" disabled={addrBusy} onClick={() => void setDefaultAddress(a.id)}>
                          Make default
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={addrBusy}
                        onClick={() => {
                          setAddrError(null);
                          setAddrForm({
                            id: a.id,
                            label: a.label,
                            line1: a.line1,
                            area: a.area,
                            city: a.city,
                            instructions: a.instructions ?? '',
                          });
                        }}
                      >
                        <Pencil className="h-3 w-3" /> Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-crimson hover:bg-crimson-soft"
                        disabled={addrBusy}
                        onClick={() => void deleteAddress(a.id)}
                      >
                        <Trash2 className="h-3 w-3" /> Delete
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>

        {/* Side column */}
        <div className="space-y-6">
          {/* Account */}
          <Card className="p-5">
            <h2 className="text-base font-bold text-ink">Account</h2>
            <dl className="mt-3 space-y-2 text-sm">
              <div>
                <dt className="text-[11px] font-bold tracking-wider text-ink-faint uppercase">Email</dt>
                <dd className="break-all font-semibold text-ink">{me.email}</dd>
              </div>
              <div className="flex gap-6">
                <div>
                  <dt className="text-[11px] font-bold tracking-wider text-ink-faint uppercase">Role</dt>
                  <dd>
                    <Badge tone={me.role === 'ADMIN' ? 'dark' : 'neutral'}>{me.role === 'ADMIN' ? 'Admin' : 'Customer'}</Badge>
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-bold tracking-wider text-ink-faint uppercase">Account type</dt>
                  <dd>
                    <Badge tone={me.isEval ? 'sky' : 'outline'}>{me.isEval ? 'Eval / demo user' : 'Registered'}</Badge>
                  </dd>
                </div>
              </div>
              <div>
                <dt className="text-[11px] font-bold tracking-wider text-ink-faint uppercase">Orders placed</dt>
                <dd className="font-semibold text-ink">{me.stats.orderCount}</dd>
              </div>
              <div>
                <dt className="text-[11px] font-bold tracking-wider text-ink-faint uppercase">Member since</dt>
                <dd className="text-ink-soft">{new Date(me.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</dd>
              </div>
            </dl>
          </Card>

          {/* Memory */}
          <Card className="p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-soft text-amber">
                  <Brain className="h-4 w-4" />
                </span>
                <h2 className="text-base font-bold text-ink">Preference memory</h2>
              </div>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-ink-soft">
              Built only from your past orders (favourite dishes, cuisines, typical spend) to personalise Genie. It is never used to infer
              or relax allergies or diet — those come only from the strict profile above.
            </p>

            {memoryError ? (
              <Alert tone="crimson" className="mt-3 py-2">
                {memoryError}
              </Alert>
            ) : null}
            {memoryNotice ? (
              <Alert tone="sage" className="mt-3 py-2">
                {memoryNotice}
              </Alert>
            ) : null}

            {!memory ? (
              <p className="mt-3 text-xs text-ink-faint">Loading memory…</p>
            ) : !hasMemory ? (
              <p className="mt-3 rounded-xl border border-dashed border-line-strong px-3 py-4 text-center text-xs text-ink-soft">
                Nothing remembered yet — memory starts building after your first delivered or active order.
              </p>
            ) : (
              <div className="mt-3 space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-xl bg-cream p-2.5">
                    <p className="text-[10px] font-bold tracking-wider text-ink-faint uppercase">Orders remembered</p>
                    <p className="mt-0.5 text-base font-bold text-ink">{m?.orderCount ?? 0}</p>
                  </div>
                  <div className="rounded-xl bg-cream p-2.5">
                    <p className="text-[10px] font-bold tracking-wider text-ink-faint uppercase">Avg order total</p>
                    <p className="mt-0.5 text-base font-bold text-ink">{inr(m?.avgOrderTotal ?? 0)}</p>
                  </div>
                </div>
                {m?.lastRestaurantName ? (
                  <div>
                    <p className="font-bold text-ink">Last order</p>
                    <p className="text-ink-soft">
                      {m.lastOrderNumber} · {m.lastRestaurantName}
                      {m.lastOrderTotal != null ? ` · ${inr(m.lastOrderTotal)}` : ''}
                      {m.lastOrderAt ? ` · ${timeAgo(m.lastOrderAt)}` : ''}
                    </p>
                    {m.lastOrderItems && m.lastOrderItems.length > 0 ? (
                      <p className="mt-0.5 text-ink-faint">{m.lastOrderItems.map((i) => `${i.quantity}× ${i.name}`).join(', ')}</p>
                    ) : null}
                  </div>
                ) : null}
                {m?.favoriteDishes && m.favoriteDishes.length > 0 ? (
                  <div>
                    <p className="font-bold text-ink">Favourite dishes</p>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {m.favoriteDishes.slice(0, 6).map((d) => (
                        <Badge key={`${d.name}-${d.restaurantName}`} tone="amber">
                          {d.name} ×{d.count}
                        </Badge>
                      ))}
                    </div>
                  </div>
                ) : null}
                {m?.favoriteCuisines && m.favoriteCuisines.length > 0 ? (
                  <div>
                    <p className="font-bold text-ink">Favourite cuisines</p>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {m.favoriteCuisines.slice(0, 5).map((c) => (
                        <Badge key={c.cuisine} tone="outline">
                          {c.cuisine} ×{c.count}
                        </Badge>
                      ))}
                    </div>
                  </div>
                ) : null}
                {m?.favoriteRestaurants && m.favoriteRestaurants.length > 0 ? (
                  <div>
                    <p className="font-bold text-ink">Favourite restaurants</p>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {m.favoriteRestaurants.slice(0, 4).map((r) => (
                        <Badge key={r.restaurantId} tone="neutral">
                          {r.name} ×{r.count}
                        </Badge>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            )}

            <Button
              variant="outline"
              size="sm"
              className="mt-4 w-full text-crimson hover:border-crimson/40"
              disabled={memoryBusy || !hasMemory}
              loading={memoryBusy}
              onClick={() => void deleteMemory()}
            >
              {!memoryBusy ? <Trash2 className="h-3.5 w-3.5" /> : null} Delete remembered preferences
            </Button>
            {memory?.updatedAt ? (
              <p className="mt-2 text-center text-[11px] text-ink-faint">Updated {timeAgo(memory.updatedAt)}</p>
            ) : null}
          </Card>

          <div className="flex items-start gap-2 rounded-2xl border border-line bg-white/70 p-4 text-[11px] leading-relaxed text-ink-soft">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-sage" />
            <span>
              Tightening your allergies or switching to a stricter diet immediately blocks unsafe dishes already in your cart at the
              next cart, preview or order check.
            </span>
          </div>

          <Button variant="ghost" size="sm" className="text-ink-soft" onClick={() => router.push('/orders')}>
            <X className="h-3.5 w-3.5" /> View order history instead
          </Button>
        </div>
      </div>
    </div>
  );
}
