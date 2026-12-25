'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowRight, Check, Leaf, LogIn, ShieldCheck, Sparkles, UserPlus, UtensilsCrossed, Zap } from 'lucide-react';
import { useAuth } from '@/components/auth-provider';
import { Alert, Button, Card, Tabs } from '@/components/ui';
import { API_URL, apiFetch } from '@/lib/api';
import { ALLERGENS, CITIES, DIETS, errorMessage, type Allergen, type Diet } from '@/lib/types';
import { cn } from '@/lib/utils';

interface AuthResponse {
  token: string;
  user: { id: string; email: string; name: string; role: 'CUSTOMER' | 'ADMIN'; isEval: boolean };
}

interface EvalResponse {
  token: string;
  userId: string;
  profile: { diet: string; allergens: string[]; city: string; budget: number | null };
  address: { label: string; line1: string; area: string; city: string };
}

function AuthInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { token, me, ready, setSession } = useAuth();
  const initialTab = params.get('demo') ? 'demo' : params.get('mode') === 'signup' ? 'signup' : 'login';
  const [tab, setTab] = React.useState(initialTab);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Login form
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');

  // Signup form
  const [name, setName] = React.useState('');
  const [signupEmail, setSignupEmail] = React.useState('');
  const [signupPassword, setSignupPassword] = React.useState('');

  // Demo / eval profile
  const [diet, setDiet] = React.useState<Diet>('veg');
  const [allergens, setAllergens] = React.useState<Allergen[]>([]);
  const [city, setCity] = React.useState('Bengaluru');
  const [budget, setBudget] = React.useState<string>('400');

  const toggleAllergen = (a: Allergen) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const afterAuth = async (newToken: string, dest: string) => {
    await setSession(newToken);
    router.push(dest);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await apiFetch<AuthResponse>('/api/auth/login', {
        method: 'POST',
        token: null,
        body: { email, password },
      });
      await afterAuth(res.token, res.user.role === 'ADMIN' ? '/admin' : '/dashboard');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await apiFetch<AuthResponse>('/api/auth/signup', {
        method: 'POST',
        token: null,
        body: { name, email: signupEmail, password: signupPassword },
      });
      await afterAuth(res.token, '/onboarding');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDemo = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const parsedBudget = budget.trim() === '' ? undefined : Number(budget);
      const res = await apiFetch<EvalResponse>('/api/eval/token', {
        method: 'POST',
        token: null,
        body: { diet, allergens, city, ...(parsedBudget !== undefined && Number.isFinite(parsedBudget) ? { budget: parsedBudget } : {}) },
      });
      await afterAuth(res.token, '/dashboard');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (ready && token && me) {
    return (
      <div className="mx-auto max-w-md px-4 py-16">
        <Card className="p-7 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-sage-soft text-sage">
            <Check className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-xl font-bold text-ink">You&apos;re signed in as {me.name}</h1>
          <p className="mt-1 text-sm text-ink-soft">
            {me.email} · {me.profile.city} · {me.profile.diet}
          </p>
          <div className="mt-6 grid gap-2">
            <Button onClick={() => router.push(me.role === 'ADMIN' ? '/admin' : '/dashboard')}>
              Continue to {me.role === 'ADMIN' ? 'Admin' : 'Dashboard'} <ArrowRight className="h-4 w-4" />
            </Button>
            <Button variant="outline" onClick={() => router.push('/genie')}>
              <Sparkles className="h-4 w-4 text-coral" /> Open Genie chat
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto grid max-w-6xl gap-10 px-4 py-10 sm:px-6 lg:grid-cols-[1fr_1.05fr] lg:items-center lg:py-16">
      {/* Left pitch */}
      <div className="hidden lg:block">
        <div className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink-soft">
          <ShieldCheck className="h-3.5 w-3.5 text-sage" /> Your profile drives every safety check
        </div>
        <h1 className="mt-6 text-4xl leading-[1.08] font-bold tracking-[-0.03em] text-ink">
          One profile. <br />
          <span className="font-display font-bold text-coral italic">Zero</span> accidental allergens.
        </h1>
        <p className="mt-4 max-w-md text-[15px] leading-relaxed text-ink-soft">
          Tell TWIGGY your diet, allergies, city and usual budget once. Every restaurant list, menu, cart add, preview and
          order is then checked against it by the backend — not just the chatbot.
        </p>
        <ul className="mt-8 space-y-3.5">
          {[
            { icon: Leaf, text: 'Veg, Jain, eggetarian or non-veg — enforced on every dish.' },
            { icon: ShieldCheck, text: 'Allergen metadata is fail-closed: unknown means blocked.' },
            { icon: Zap, text: 'Try the demo profile tab to skip signup in seconds.' },
          ].map((f) => (
            <li key={f.text} className="flex items-center gap-3 text-sm text-ink">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-coral-soft text-coral-dark">
                <f.icon className="h-4 w-4" />
              </span>
              {f.text}
            </li>
          ))}
        </ul>
        <div className="mt-10 flex items-center gap-3 text-xs text-ink-faint">
          <UtensilsCrossed className="h-4 w-4 text-coral" />
          Local API: <code className="font-mono">{API_URL}</code>
        </div>
      </div>

      {/* Form card */}
      <Card className="p-6 sm:p-8">
        <div className="mb-6 flex items-center justify-between gap-3">
          <Tabs
            value={tab}
            onChange={(v) => {
              setTab(v);
              setError(null);
            }}
            tabs={[
              { value: 'login', label: 'Log in' },
              { value: 'signup', label: 'Sign up' },
              { value: 'demo', label: 'Demo profile' },
            ]}
          />
          <Link href="/" className="text-xs font-semibold text-ink-soft hover:text-ink">
            ← Home
          </Link>
        </div>

        {error ? (
          <Alert tone="crimson" className="mb-5">
            {error}
          </Alert>
        ) : null}

        {tab === 'login' ? (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <h2 className="text-xl font-bold text-ink">Welcome back</h2>
              <p className="mt-1 text-sm text-ink-soft">Log in to see your cart, orders and Genie chats.</p>
            </div>
            <div>
              <label className="field-label" htmlFor="login-email">
                Email
              </label>
              <input
                id="login-email"
                type="email"
                required
                autoComplete="email"
                className="field"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label" htmlFor="login-password">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                required
                autoComplete="current-password"
                className="field"
                placeholder="At least 8 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <Button type="submit" className="w-full" size="lg" loading={busy}>
              {!busy ? <LogIn className="h-4 w-4" /> : null} Log in
            </Button>
            <p className="text-center text-xs text-ink-soft">
              New to Twiggy?{' '}
              <button type="button" className="cursor-pointer font-semibold text-coral hover:underline" onClick={() => setTab('signup')}>
                Create an account
              </button>
            </p>
          </form>
        ) : null}

        {tab === 'signup' ? (
          <form onSubmit={handleSignup} className="space-y-4">
            <div>
              <h2 className="text-xl font-bold text-ink">Create your account</h2>
              <p className="mt-1 text-sm text-ink-soft">Next step sets your diet, allergies, city and budget.</p>
            </div>
            <div>
              <label className="field-label" htmlFor="signup-name">
                Full name
              </label>
              <input
                id="signup-name"
                required
                maxLength={80}
                className="field"
                placeholder="Aarav Sharma"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label" htmlFor="signup-email">
                Email
              </label>
              <input
                id="signup-email"
                type="email"
                required
                autoComplete="email"
                className="field"
                placeholder="you@example.com"
                value={signupEmail}
                onChange={(e) => setSignupEmail(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label" htmlFor="signup-password">
                Password
              </label>
              <input
                id="signup-password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                className="field"
                placeholder="Minimum 8 characters"
                value={signupPassword}
                onChange={(e) => setSignupPassword(e.target.value)}
              />
              <p className="mt-1 text-[11px] text-ink-faint">Stored hashed with scrypt — never in plain text.</p>
            </div>
            <Button type="submit" className="w-full" size="lg" loading={busy}>
              {!busy ? <UserPlus className="h-4 w-4" /> : null} Create account
            </Button>
            <p className="text-center text-xs text-ink-soft">
              Already have an account?{' '}
              <button type="button" className="cursor-pointer font-semibold text-coral hover:underline" onClick={() => setTab('login')}>
                Log in
              </button>
            </p>
          </form>
        ) : null}

        {tab === 'demo' ? (
          <form onSubmit={handleDemo} className="space-y-4">
            <div>
              <h2 className="text-xl font-bold text-ink">Spin up a demo profile</h2>
              <p className="mt-1 text-sm text-ink-soft">
                Uses the official <code className="font-mono text-xs">POST /api/eval/token</code> endpoint to create a fresh
                user with this exact profile for evaluation.
              </p>
            </div>
            <div>
              <span className="field-label">Diet</span>
              <div className="grid grid-cols-2 gap-2">
                {DIETS.map((d) => (
                  <button
                    type="button"
                    key={d.value}
                    onClick={() => setDiet(d.value)}
                    title={d.hint}
                    className={cn(
                      'cursor-pointer rounded-xl border px-3 py-2.5 text-left text-sm font-semibold transition',
                      diet === d.value ? 'border-coral bg-coral-soft text-coral-dark' : 'border-line bg-white text-ink-soft hover:border-line-strong',
                    )}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="field-label">Allergens</span>
              <div className="flex flex-wrap gap-2">
                {ALLERGENS.map((a) => {
                  const on = allergens.includes(a.value);
                  return (
                    <button
                      type="button"
                      key={a.value}
                      onClick={() => toggleAllergen(a.value)}
                      className={cn(
                        'cursor-pointer rounded-full border px-3 py-1.5 text-xs font-semibold transition',
                        on ? 'border-crimson bg-crimson-soft text-crimson' : 'border-line bg-white text-ink-soft hover:border-line-strong',
                      )}
                    >
                      {on ? '✓ ' : ''}
                      {a.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="field-label" htmlFor="demo-city">
                  City
                </label>
                <select id="demo-city" className="field" value={city} onChange={(e) => setCity(e.target.value)}>
                  {CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="demo-budget">
                  Budget (optional)
                </label>
                <input
                  id="demo-budget"
                  type="number"
                  min={50}
                  max={100000}
                  className="field"
                  placeholder="e.g. 400"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                />
              </div>
            </div>
            <Button type="submit" className="w-full" size="lg" loading={busy}>
              {!busy ? <Sparkles className="h-4 w-4" /> : null} Start with this profile
            </Button>
            <p className="text-center text-[11px] text-ink-faint">
              A fresh user + default address is created each time. Budget is a soft default you can override per order.
            </p>
          </form>
        ) : null}
      </Card>
    </div>
  );
}

export default function AuthPage() {
  return (
    <React.Suspense fallback={<div className="py-24 text-center text-sm text-ink-soft">Loading…</div>}>
      <AuthInner />
    </React.Suspense>
  );
}
