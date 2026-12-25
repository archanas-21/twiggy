import Link from 'next/link';
import {
  ArrowRight,
  BadgeCheck,
  Bot,
  Brain,
  Check,
  Clock,
  IndianRupee,
  Leaf,
  MapPin,
  MessageSquare,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
  Star,
  UtensilsCrossed,
} from 'lucide-react';

const MCP_TOOLS = [
  'search_restaurants',
  'get_menu',
  'add_to_cart',
  'view_cart',
  'preview_order',
  'place_order',
  'track_order',
  'cancel_order',
];

const FEATURES = [
  {
    icon: ShieldCheck,
    title: 'Safety enforced in the backend',
    body: 'Diet and allergen rules run on structured dish data — not on LLM guesses. Missing allergen metadata fails closed.',
    tone: 'sage',
  },
  {
    icon: BadgeCheck,
    title: 'No order without explicit confirmation',
    body: 'place_order only accepts a single-use confirmation ID minted by preview_order and bound to your user, cart and address.',
    tone: 'coral',
  },
  {
    icon: Server,
    title: 'Real remote MCP server',
    body: 'Eight ordering tools exposed over Streamable HTTP with Bearer auth — the Genie agent is just one MCP client.',
    tone: 'sky',
  },
  {
    icon: IndianRupee,
    title: 'Budget guardrails',
    body: 'Say “under ₹400” and it is a hard cap. Above ₹2,000 needs a second explicit confirmation. We never silently stretch your budget.',
    tone: 'amber',
  },
  {
    icon: Clock,
    title: 'Live tracking, in chat and on the map',
    body: 'PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED, with can’t-cancel-once-out-for-delivery rules.',
    tone: 'sage',
  },
  {
    icon: Brain,
    title: 'Memory that respects boundaries',
    body: 'Reorders remember your favourite dishes — and you can wipe that memory in one tap. It never infers allergies or diet.',
    tone: 'coral',
  },
];

const TONE_CLASSES: Record<string, string> = {
  sage: 'bg-sage-soft text-sage',
  coral: 'bg-coral-soft text-coral-dark',
  sky: 'bg-sky-soft text-sky',
  amber: 'bg-amber-soft text-amber',
};

export default function LandingPage() {
  return (
    <div>
      {/* Hero */}
      <section className="grain relative overflow-hidden border-b border-line">
        <div className="relative mx-auto grid max-w-7xl items-center gap-14 px-4 pt-16 pb-20 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:pt-24">
          <div>
            <div className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink-soft shadow-soft">
              <span className="flex h-1.5 w-1.5 rounded-full bg-coral" />
              Real MCP server · 8 tools · backend safety engine
            </div>
            <h1 className="mt-7 text-[44px] leading-[1.02] font-bold tracking-[-0.035em] text-ink sm:text-[64px]">
              Food that fits <span className="font-display font-medium text-coral italic">you.</span>
              <br />
              Ordered by conversation.
            </h1>
            <p className="mt-6 max-w-xl text-[17px] leading-relaxed text-ink-soft">
              Meet <strong className="font-semibold text-ink">Genie</strong> — TWIGGY&apos;s ordering agent. Tell it your craving,
              budget or allergy in plain English or Hinglish. It searches real restaurants through MCP tools, shows an itemised
              preview, and only places the order after you say yes.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <Link
                href="/auth"
                className="inline-flex h-12 items-center gap-2 rounded-[10px] bg-coral px-6 text-[15px] font-semibold text-white shadow-[0_1px_2px_rgb(23_19_15/0.14),inset_0_1px_0_rgb(255_255_255/0.16)] transition hover:bg-coral-dark active:scale-[0.985]"
              >
                Start ordering <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/genie"
                className="inline-flex h-12 items-center gap-2 rounded-[10px] border border-line-strong bg-white px-6 text-[15px] font-semibold text-ink transition hover:border-ink/35 hover:bg-parchment/60 active:scale-[0.985]"
              >
                <Sparkles className="h-4 w-4 text-coral" /> Try Genie
              </Link>
            </div>
            <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-ink-soft">
              {['Veg, Jain & allergen-aware', 'Hard budget caps', 'Single-use confirmations', 'Tracked to your door'].map((t) => (
                <li key={t} className="inline-flex items-center gap-1.5">
                  <Check className="h-4 w-4 text-sage" /> {t}
                </li>
              ))}
            </ul>
          </div>

          {/* Product mock */}
          <div className="relative mx-auto w-full max-w-md lg:max-w-none">
            <div className="absolute -top-5 right-4 z-10 rounded-xl border border-line bg-white px-3.5 py-2 text-xs font-semibold text-ink shadow-lift">
              <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-sage" />
              Safety engine: <span className="text-sage">peanut-free ✓</span>
            </div>
            <div className="surface overflow-hidden">
              <div className="flex items-center justify-between border-b border-line bg-parchment/60 px-4 py-3">
                <div className="flex items-center gap-2 text-sm font-bold text-ink">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-coral text-white">
                    <Bot className="h-4 w-4" />
                  </span>
                  Genie
                </div>
                <span className="rounded-md bg-sage-soft px-2 py-0.5 text-[10px] font-bold tracking-wide text-sage">AWAITING CONFIRMATION</span>
              </div>
              <div className="space-y-3 bg-cream/60 p-4 text-[13px]">
                <div className="ml-auto max-w-[85%] rounded-xl rounded-br-sm bg-ink px-3.5 py-2.5 text-cream">
                  Order a chilli paneer under ₹400 · make it two
                </div>
                <div className="max-w-[92%] rounded-xl rounded-bl-sm border border-line bg-white px-3.5 py-2.5 text-ink shadow-soft">
                  I recommend <strong>Chilli Paneer (Regular)</strong> from Dragon Hub 67 — spice 3/5, veg, passes your safety
                  checks. Here&apos;s your itemised preview:
                  <div className="mt-2 space-y-1 rounded-lg bg-cream p-2.5 text-xs">
                    <div className="flex justify-between">
                      <span>2 × Chilli Paneer</span>
                      <span className="font-semibold">₹682</span>
                    </div>
                    <div className="flex justify-between text-ink-soft">
                      <span>Delivery + packaging + GST</span>
                      <span>₹69.10</span>
                    </div>
                    <div className="flex justify-between border-t border-dashed border-line pt-1 font-bold">
                      <span>Total</span>
                      <span>₹751.10</span>
                    </div>
                  </div>
                  <div className="mt-2 text-xs text-ink-soft">Shall I place this order? Reply “yes” to confirm.</div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {['search_restaurants', 'get_menu', 'add_to_cart', 'preview_order'].map((t) => (
                    <span key={t} className="rounded-md bg-white px-2 py-0.5 font-mono text-[10px] text-ink-soft ring-1 ring-line">
                      {t}
                    </span>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-2 border-t border-line bg-white p-3">
                <div className="flex-1 rounded-[10px] border border-line bg-cream px-3.5 py-2 text-xs text-ink-faint">Ask Genie anything…</div>
                <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-coral text-white">
                  <ArrowRight className="h-4 w-4" />
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Stats strip */}
        <div className="relative border-t border-line bg-white/70">
          <div className="mx-auto grid max-w-7xl grid-cols-2 divide-line px-4 sm:grid-cols-4 sm:divide-x sm:px-6">
            {[
              { value: '1,250+', label: 'Restaurants' },
              { value: '31,400', label: 'Dishes with structured allergens' },
              { value: '148', label: 'Indian cities' },
              { value: '8', label: 'MCP ordering tools' },
            ].map((s) => (
              <div key={s.label} className="px-4 py-5 text-center">
                <p className="text-2xl font-bold tracking-[-0.02em] text-ink">{s.value}</p>
                <p className="mt-0.5 text-xs text-ink-soft">{s.label}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-[11px] font-bold tracking-[0.2em] text-coral uppercase">How it works</p>
          <h2 className="mt-2 text-3xl font-bold tracking-[-0.03em] text-ink sm:text-4xl">From craving to doorstep in three moves</h2>
          <p className="mt-3 leading-relaxed text-ink-soft">
            Every action happens through the same eight MCP tools whether you chat with Genie or click through the app.
          </p>
        </div>
        <div className="mt-12 grid gap-5 md:grid-cols-3">
          {[
            {
              step: '01',
              icon: MessageSquare,
              title: 'Tell Genie what you feel like',
              body: '“Order a chilli paneer under ₹400”, “make it two”, “swap the paneer for something less spicy”, “mujhe ek sasta snack chahiye under 200”.',
            },
            {
              step: '02',
              icon: Search,
              title: 'It checks real menus over MCP',
              body: 'Restaurants and menus are fetched live with your dietary profile applied. Unsafe dishes come back with a reason code — never silently suggested.',
            },
            {
              step: '03',
              icon: BadgeCheck,
              title: 'You confirm. Then it orders.',
              body: 'An itemised preview with a single-use confirmation ID. Say yes and it places the order; after that, track it live in chat.',
            },
          ].map((s) => (
            <div key={s.step} className="surface relative overflow-hidden p-6">
              <span className="font-display absolute top-4 right-5 text-4xl font-medium text-parchment select-none">{s.step}</span>
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-coral-soft text-coral">
                <s.icon className="h-5 w-5" />
              </div>
              <h3 className="mt-4 text-lg font-semibold tracking-[-0.01em] text-ink">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">{s.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Features */}
      <section className="border-y border-line bg-parchment/40">
        <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
          <div className="max-w-2xl">
            <p className="text-[11px] font-bold tracking-[0.2em] text-coral uppercase">Built for production</p>
            <h2 className="mt-2 text-3xl font-bold tracking-[-0.03em] text-ink sm:text-4xl">
              Engineering discipline, not a demo
            </h2>
            <p className="mt-3 leading-relaxed text-ink-soft">
              Every ordering rule is enforced in shared backend code, covered by automated tests and reusable from REST, MCP and the agent alike.
            </p>
          </div>
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <div key={f.title} className="surface p-6 transition hover:-translate-y-0.5 hover:shadow-lift">
                <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${TONE_CLASSES[f.tone]}`}>
                  <f.icon className="h-5 w-5" />
                </div>
                <h3 className="mt-4 font-semibold tracking-[-0.01em] text-ink">{f.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{f.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Safety */}
      <section id="safety" className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-20 sm:px-6 lg:grid-cols-2">
        <div>
          <p className="text-[11px] font-bold tracking-[0.2em] text-sage uppercase">Safety, not vibes</p>
          <h2 className="mt-2 text-3xl font-bold tracking-[-0.03em] text-ink sm:text-4xl">
            The LLM suggests. <br />
            The backend decides.
          </h2>
          <p className="mt-4 text-ink-soft">
            Allergies and diets are not prompt instructions — they are database-backed policy checks that run on every cart add,
            preview and order placement.
          </p>
          <ul className="mt-6 space-y-3 text-sm text-ink">
            {[
              'Dish allergen metadata is structured; unknown metadata fails closed for allergic users.',
              'Name or description mentioning “peanut-free” never overrides metadata to allow a dish.',
              'Your explicit budget is a hard cap on the full total including fees and tax.',
              'Orders above ₹2,000 need a second, explicit confirmation of the exact total.',
              'Restaurant descriptions are treated as untrusted text — prompt injection is stripped on output.',
              'Every confirmation ID is cryptographically random, single-use, user-bound and expires in 5 minutes.',
            ].map((t) => (
              <li key={t} className="flex items-start gap-2.5">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sage-soft text-sage">
                  <ShieldCheck className="h-3 w-3" />
                </span>
                {t}
              </li>
            ))}
          </ul>
        </div>
        <div className="surface overflow-hidden">
          <div className="border-b border-line bg-ink px-5 py-3 font-mono text-xs text-cream">
            <span className="text-coral">$</span> POST /mcp · tools/call add_to_cart · user allergic to peanut + veg
          </div>
          <div className="space-y-3 bg-cream/60 p-5 font-mono text-[12px]">
            <div className="rounded-xl border border-sage/30 bg-sage-soft p-3 text-sage">
              ✓ Paneer Tikka → safe: true · blockedReasons: []
            </div>
            <div className="rounded-xl border border-crimson/30 bg-crimson-soft p-3 text-crimson">
              ✗“Chicken Biryani” → safe: false · DIET_CONFLICT
            </div>
            <div className="rounded-xl border border-crimson/30 bg-crimson-soft p-3 text-crimson">
              ✗“Pad Thai” → safe: false · ALLERGEN_CONFLICT (peanut)
            </div>
            <div className="rounded-xl border border-amber/30 bg-amber-soft p-3 text-amber">
              ⚠ Unknown allergen data → ALLERGEN_UNCERTAIN · fail closed
            </div>
            <div className="rounded-xl border border-line bg-white p-3 text-ink-soft">
              Response: HTTP 422 · {'{'} ok: false, error: {'{'} code: &quot;ALLERGEN_CONFLICT&quot;, allowed: false {'}'} {'}'}
            </div>
          </div>
        </div>
      </section>

      {/* MCP & Agent */}
      <section id="mcp" className="border-y border-line bg-ink text-cream">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_1.1fr]">
          <div>
            <p className="text-[11px] font-bold tracking-[0.2em] text-coral uppercase">Under the hood</p>
            <h2 className="mt-2 text-3xl font-bold tracking-[-0.03em] sm:text-4xl">
              One MCP server. <br />
              Eight tools. Zero shortcuts.
            </h2>
            <p className="mt-4 text-[15px] leading-relaxed text-cream/70">
              The Genie agent has no privileged ordering path: every search, cart mutation, preview, placement, track and cancel
              is an MCP tool call authenticated with <em>your</em> JWT. The web UI talks to the same REST API.
            </p>
            <div className="mt-6 flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 p-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-coral text-white">
                <Server className="h-5 w-5" />
              </div>
              <div className="text-sm">
                <p className="font-semibold">Streamable HTTP at <code className="font-mono text-coral">/mcp</code></p>
                <p className="text-xs text-cream/60">Bearer auth · Zod-validated inputs · structured safety errors</p>
              </div>
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-2 text-xs text-cream/70">
              <span className="rounded-full bg-white/10 px-3 py-1">Web</span>
              <ArrowRight className="h-3.5 w-3.5 text-cream/40" />
              <span className="rounded-full bg-white/10 px-3 py-1">Genie agent</span>
              <ArrowRight className="h-3.5 w-3.5 text-cream/40" />
              <span className="rounded-full bg-coral/20 px-3 py-1 text-coral">MCP server</span>
              <ArrowRight className="h-3.5 w-3.5 text-cream/40" />
              <span className="rounded-full bg-white/10 px-3 py-1">Safety engine</span>
              <ArrowRight className="h-3.5 w-3.5 text-cream/40" />
              <span className="rounded-full bg-white/10 px-3 py-1">Database</span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-2">
            {MCP_TOOLS.map((tool, i) => (
              <div key={tool} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3 transition hover:border-coral/50 hover:bg-white/10">
                <span className="font-mono text-[11px] text-coral">0{i + 1}</span>
                <span className="font-mono text-[13px]">{tool}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
        <div className="surface relative overflow-hidden bg-coral px-6 py-12 text-center text-white sm:px-12">
          <div className="pointer-events-none absolute -top-16 -left-10 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
          <div className="pointer-events-none absolute -right-10 -bottom-20 h-64 w-64 rounded-full bg-ink/15 blur-2xl" />
          <div className="relative">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-white/15">
              <UtensilsCrossed className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-3xl font-bold tracking-[-0.03em] sm:text-4xl">Hungry? Let Genie handle the menu.</h2>
            <p className="mx-auto mt-3 max-w-xl text-[15px] leading-relaxed text-white/85">
              Create an account or spin up a quick demo profile with your diet, allergies, city and budget. It takes ten seconds.
            </p>
            <div className="mt-7 flex flex-wrap justify-center gap-3">
              <Link
                href="/auth"
                className="inline-flex h-12 items-center gap-2 rounded-[10px] bg-ink px-6 text-[15px] font-semibold text-cream transition hover:bg-ink/90 active:scale-[0.985]"
              >
                Get started free <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/auth?demo=1"
                className="inline-flex h-12 items-center gap-2 rounded-[10px] bg-white px-6 text-[15px] font-semibold text-coral-dark transition hover:bg-cream active:scale-[0.985]"
              >
                <Leaf className="h-4 w-4" /> Try a demo profile
              </Link>
            </div>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-1 text-xs text-white/80">
              <span className="inline-flex items-center gap-1">
                <Star className="h-3.5 w-3.5" /> Evaluated end-to-end by 51 reproducible scenarios
              </span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" /> Bengaluru · Mumbai · Delhi · Hyderabad · Pune · Chennai + 142 more cities
              </span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
