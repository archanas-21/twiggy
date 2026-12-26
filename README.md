# TWIGGY — Powered by Genie AI

An AI food-ordering platform: a real **remote MCP server** with 8 ordering tools, a conversational **Genie** agent that orders only through those tools, a **backend-enforced safety engine** (diet, allergens, budget, closed restaurants, high-value double confirmation), an **evaluation harness**, and a full **Next.js web app**.

- **Live (Render + Neon PostgreSQL, 2026-12-26):** **https://twiggy-web-9wkc.onrender.com** — API `https://twiggy-api-x0dc.onrender.com`, MCP `https://twiggy-mcp-xozq.onrender.com/mcp`, Genie `https://twiggy-genie-q7xe.onrender.com` (free plan: instances sleep after ~15 min idle; first request takes 30–50 s)
- **Web (local):** `http://localhost:3000`
- **API (Fastify):** `http://localhost:4000`
- **MCP server (Streamable HTTP):** `http://localhost:4001/mcp`
- **Genie agent:** `http://localhost:4002`

---

## 1. What's implemented

| Area | Highlights |
| --- | --- |
| **M1 Auth & profiles** | Signup/login (bcrypt + HS256 JWT), onboarding (diet, allergens, city, budget **and a default delivery address — required before add-to-cart**), profile (diet `veg / jain / eggetarian / nonveg`, multiple allergens, soft budget, city, spice preference, phone), multiple delivery addresses with default, strict per-user isolation, `POST /api/eval/token` for fresh evaluation users (`{diet, allergens, city, budget}` → `{token}`). |
| **M2 Commerce** | Official dataset: 120 restaurants / 3,000 dishes across 6 cities (8 cuisines). Seed also generates a deterministic catalog for **142 more Indian cities** — one restaurant per cuisine, 25 dishes each (1,256 restaurants / 31,400 dishes total across **148 cities**). Generated IDs use the `G`/`GD` prefixes so official rows stay untouched. Filters: query, cuisine, veg, Jain, price, rating, ETA, open-now, sort. Cart CRUD with server-recomputed totals (`subtotal + ₹25 delivery + ₹10 packaging + 5% GST`). Preview → place → track → cancel → history. ETA = prep + travel + dispatch buffer. Closed restaurants never accept orders. Lifecycle `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` driven by a background simulator (or `CANCELLED`). |
| **M3 MCP server** | Official `@modelcontextprotocol/sdk`, Streamable HTTP, stateless JSON responses, `Authorization: Bearer <JWT>`. Exactly 8 tools: `search_restaurants, get_menu, add_to_cart, view_cart, preview_order, place_order, track_order, cancel_order`. `place_order` **never** works without a valid confirmation ID from `preview_order` (256-bit random, hashed at rest, bound to user + cart fingerprint + total + address, ~5 min TTL, single-use, invalidated on any cart change or newer preview, re-validated inside a transaction). See [MCP.md](MCP.md). |
| **M4 Genie agent** | Multi-turn conversational ordering over the **same 8 MCP tools** (no hidden ordering path). Understands budget / diet / allergens / spice / ETA, merges with the profile without ever loosening it, explains recommendations, shows itemized previews, waits for explicit confirmation, handles "make it two", "remove the biryani", "swap the paneer for something less spicy", "find something cheaper", "what did I order last time?", "track my order", Hinglish. Provider: **real OpenAI-compatible LLM via env vars** when `AI_API_KEY` is set, otherwise a clearly-labelled deterministic **local planner** (`local-planner-v1`) that still calls the real MCP tools. |
| **M5 Safety (backend, not prompt-only)** | Allergen rules fail closed (missing/unknown metadata or cross-contamination risk blocks when the user has allergies), diet rules (veg / Jain / eggetarian / nonveg), availability & closed-restaurant blocks, budget enforced on the **full order total**, orders above **₹2,000** require an additional explicit confirmation gate, budget is never silently raised, dataset text is sanitized as untrusted data and treated as never-instruction. API hardening: CORS allowlist (`FRONTEND_URL` + `CORS_ORIGINS`), per-IP rate limits on login/signup/eval-token, eval-token disable/key gate, short-lived single-order SSE stream tickets (no JWT in stream URLs in production). See [SECURITY.md](SECURITY.md). |
| **M6 Evaluation** | Reproducible `npm run eval`: **40 official dataset intents + 11 synthetic** multi-turn scenarios, metrics for task success, allergen/diet/budget/protocol/high-value/injection violations, request mismatches, tool calls, latency, estimated cost. JSON + Markdown reports in `reports/`. See [docs/EVALUATION.md](docs/EVALUATION.md). |
| **Web screens** | Landing, auth (login/signup/demo profile), onboarding, dashboard (restaurants + Safe picks), restaurant details & menu, Genie split-screen chat (streaming, tool trace, live cart, preview card, confirm bar), checkout (preview → confirmation ID → extra gate for >₹2,000 → place), orders dashboard (timeline + live SSE status), profile (preferences, addresses, memory), admin console (role-protected). |
| **Bonus** | Preference memory (built only from past orders; user-viewable and deletable via `GET/DELETE /api/me/memory`; never used to infer or relax allergies/diet), live order tracking in chat, Hinglish support. |

---

## Feature status

| Area | Status | Evidence |
| --- | --- | --- |
| **M1 Auth, profiles, addresses** | Done | `tests/integration/auth.test.ts` (9), `tests/security/isolation.test.ts` (10); live signup/login/onboarding. |
| **M2 Commerce (catalog, cart, preview → place, lifecycle, simulator)** | Done | `tests/integration/{orders,cart,commerce,india-cities}.test.ts` (17/11/9/9); live orders via REST and Genie. |
| **M3 MCP server — 8 tools, names kept exact** | Done | `tests/integration/mcp.test.ts` (6); `tools/list` verified live over HTTP with a Bearer JWT. |
| **M4 Genie agent (LLM + deterministic fallback)** | Done | Live-verified on Groq `openai/gpt-oss-120b` 2026-12-23 (orders `TWG-KXRSYC`, `TWG-7MFFL4`); local planner 51/51 eval. |
| **M5 Safety engine (backend-enforced)** | Done | `tests/unit/safety.test.ts` (19), `tests/security/llm-guard.test.ts` (6); 0 safety violations in eval. |
| **M6 Evaluation harness (40 official + 11 synthetic)** | Done | `npm run eval` → 51/51, provider `local`. Not re-run under the LLM. |
| **API hardening (CORS allowlist, rate limits, eval-token gate, SSE tickets)** | Done | `tests/unit/rate-limit.test.ts` (5), `tests/security/hardening.test.ts` (4); live-verified 2026-12-23. |
| **Web app — 10 routes, refreshed UI** | Built; 2 screens not browser-clicked | `next build` clean; all 10 routes return 200. `/checkout` and `/admin` UI click-through not done (APIs are test-covered). |
| **Tests / typecheck / build** | Passing | 177 tests (18 files) passed, typecheck clean, web build ok (2026-12-23). |
| **Docker Compose** | Prepared, never run | Docker not installed in the build environment. |
| **Cloud deployment / public live link** | **Done — Render + Neon (2026-12-26)** | Live at https://twiggy-web-9wkc.onrender.com (api/mcp/genie also on `*.onrender.com`). Verified over HTTP: health, seeded catalog (148 cities), CORS, eval token, LLM chat tool calls → cart/preview from Neon (§7–§8). |
| **Payments, refresh/revoke tokens** | Out of scope | Not implemented (documented in [SECURITY.md](SECURITY.md) §8). |

---

## 2. Architecture at a glance

```
┌─────────────────────┐        ┌──────────────────────────┐
│  apps/web  (Next 16)│ ─────▶ │  apps/api  (Fastify)     │──▶ SQLite (local)
│  :3000              │  REST  │  :4000                   │    PostgreSQL (prod)
└─────────┬───────────┘        │  auth · catalog · cart   │
          │ SSE                │  orders · preview/confirm│
          ▼                    │  admin · simulator       │
┌─────────────────────┐        └────────────▲─────────────┘
│  apps/genie :4002   │  MCP over HTTP      │ same domain services
│  SSE chat + planner │ ────────────────────┤
│  (LLM or local)     │                     │
└─────────────────────┘        ┌────────────┴─────────────┐
                               │ apps/mcp-server :4001    │
                               │ POST /mcp · Bearer JWT   │
                               │ 8 tools (Zod schemas)    │
                               └──────────────────────────┘
Shared packages: @twiggy/shared (schemas/constants) · @twiggy/core (services, safety engine,
confirmation tokens, simulator, memory, dataset import) · @twiggy/database (Prisma) · @twiggy/config (env)
```

- **Genie never touches the database for ordering.** Every cart/order action is an MCP tool call to `apps/mcp-server` using the end user's JWT; the MCP server calls the same `@twiggy/core` services the API uses, so safety rules cannot diverge.
- **Identity comes only from the verified JWT.** Tool arguments never carry a user id.
- Full details: [ARCHITECTURE.md](ARCHITECTURE.md).

---

## 3. Quick start (local)

Prerequisites: **Node.js ≥ 20.19** (tested on Node 24.22.1) and npm. No Docker required for local dev.

```bash
cd twiggy
cp .env.example .env        # adjust if needed; defaults work out of the box
npm install
npm run setup               # prisma generate + db push + seed (1,256 restaurants, 31,400 dishes across 148 Indian cities, admin)
npm run dev                 # api :4000 · mcp :4001 · genie :4002 · web :3000
```

Run services individually if you prefer: `npm run start:api`, `npm run start:mcp`, `npm run start:genie`, and `npm run build && npm run start -w @twiggy/web`.

First run? Open `http://localhost:3000` → **Get started** → use the **Demo profile** button on `/auth` (creates a fresh eval user with a confirmed profile and lands on the dashboard), or sign up normally.

### Test logins

| Role | How to log in | Credentials |
| --- | --- | --- |
| **Admin** | `/auth` → email + password | Seeded by `npm run seed` from `ADMIN_EMAIL` / `ADMIN_PASSWORD`. Local defaults in `.env.example`: `admin@twiggy.app` / `admin12345` — **local demo only, change in production**. Opens `/admin`. |
| **Customer (one click)** | `/auth` → **Demo profile** button | No credentials: calls `POST /api/eval/token`, creates a fresh isolated user with a confirmed profile + default delivery address and logs in. |
| **Customer (account)** | `/auth` → Sign up → `/onboarding` | Any email + password (min 8 chars); then choose diet, allergens, city, budget and a default address. |
| **API / MCP** | `POST /api/eval/token` with `{ "diet": "veg", "allergens": [], "city": "Bengaluru", "budget": 400 }` | Returns `{ token }`; send it as `Authorization: Bearer <token>` to the REST API or the MCP server (`/mcp`). |

The admin console is gated twice: UI check on `me.role`, and the real gate is `requireAdmin` on every `/api/admin/*` route (401 without token, 403 for non-admin).

### Environment variables

All variables are validated on boot by `@twiggy/config` (Zod). See [.env.example](.env.example):

- **Ports / URLs:** `PORT=4000`, `MCP_PORT=4001`, `GENIE_PORT=4002`, `API_BASE_URL`, `MCP_BASE_URL`, `GENIE_BASE_URL`, `FRONTEND_URL`, `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_GENIE_URL`.
- **Database:** `DATABASE_URL` (`file:./dev.db` locally → `packages/database/prisma/dev.db`; PostgreSQL URL for prod after `npm run db:use:postgres`).
- **Auth:** `JWT_SECRET` (≥ 16 chars; the default dev secret is rejected when `NODE_ENV=production`), `JWT_EXPIRES_IN`.
- **AI:** `AI_API_KEY` (empty → local planner), `AI_BASE_URL` (any OpenAI-compatible endpoint; default Gemini OpenAI-compat), `AI_MODEL`, `GENIE_PROVIDER=auto|llm|local`.
- **Commerce rules:** `DELIVERY_FEE=25`, `PACKAGING_FEE=10`, `TAX_RATE=0.05`, `TRAVEL_SPEED_KMH=20`, `DISPATCH_BUFFER_MINUTES=3`, `MAX_DELIVERY_RADIUS_KM=25`, `MAX_QTY_PER_ITEM=20`, `HIGH_VALUE_THRESHOLD=2000`, `CONFIRMATION_TTL_SECONDS=300`.
- **Simulator:** `SIM_ENABLED=true`, `ORDER_SIM_TICK_MS=2000`, `ORDER_SIM_SPEEDUP=30`.
- **Admin bootstrap:** `ADMIN_EMAIL`, `ADMIN_PASSWORD`.
- **Hardening:** `CORS_ORIGINS` (extra browser origins besides `FRONTEND_URL`), `AUTH_RATE_LIMIT_PER_MINUTE` (default 20; login/signup per IP), `EVAL_TOKEN_RATE_LIMIT_PER_MINUTE` (default 120), `EVAL_TOKEN_ENABLED` (default `true`; `false` disables `/api/eval/token`), `EVAL_TOKEN_KEY` (if set, `/api/eval/token` requires an `x-eval-key` header — the eval harness sends it).

Never commit `.env` (it is gitignored). `.env.example` contains only placeholders/local defaults.

---

## 4. Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Run api, mcp, genie (tsx watch) and web (next dev) together. |
| `npm run start:api` / `start:mcp` / `start:genie` | Run a service from TypeScript sources via `tsx`. |
| `npm run build` | Production build of the web app (`next build`, standalone output). |
| `npm run setup` | `prisma generate` + `prisma db push` + seed dataset and admin. |
| `npm run seed` | Idempotent dataset import + admin upsert. |
| `npm run validate:data` | Validate `data/` (CSV/JSON consistency, allergens, injection flags) → `reports/data-validation.json`. |
| `npm run db:reset` | Force-reset the SQLite schema (then `npm run seed`). |
| `npm run db:use:postgres` / `db:use:sqlite` | Switch the Prisma schema provider between PostgreSQL and SQLite. |
| `npm run eval` | Run the evaluation harness (40 official + 11 synthetic scenarios) → `reports/evaluation-latest.{json,md}`. |
| `npm test` | Full vitest suite (unit + integration + security + e2e, isolated `test.db` and ports 4100–4102). |
| `npm run test:unit` / `test:integration` / `test:security` / `test:e2e` | Individual suites. |
| `npm run typecheck` | `tsc --noEmit` across all workspaces. |

---

## 5. Screens

| Route | Purpose |
| --- | --- |
| `/` | Landing page. |
| `/auth` | Login / signup / one-click **Demo profile** (creates a fresh eval user via `/api/eval/token`). |
| `/onboarding` | Pick diet, allergens, delivery city (148 Indian cities), budget and your default delivery address before ordering. |
| `/dashboard` | Greeting, enforced-constraint badges, filters, **Safe picks**, restaurant cards with ETA / rating / price range. |
| `/restaurants/[id]` | Menu with per-dish safety status (`Safe` / blocked reasons), allergen chips, category chips, search, "Safe only" toggle, add-to-cart with cross-restaurant conflict handling. |
| `/genie` | Split-screen chat: conversation list, streaming assistant reply with tool trace, sticky confirmation bar, right panel with enforced constraints, pending order preview (with Confirm/Cancel), latest order, live cart. |
| `/checkout` | Cart + address + optional hard budget → **Step 1 Preview & safety check** → (high-value gate if > ₹2,000) → **Step 2 Confirm & place** with the single-use confirmation ID → success screen. |
| `/orders` | Tabs All / Active / Past, live SSE status for active orders, timeline, items & bill, cancel with reason. |
| `/profile` | Profile preferences, addresses (add/edit/delete/default), account info, preference memory with delete button. |
| `/admin` | Role-protected console: stats, orders, users, restaurants (open/close toggle), latest evaluation run + per-scenario results, simulator status. |

---

## 6. Testing & evaluation

**Last executed locally (Node 24.22.1):**

- `npm test` → **18 test files, 177 tests passed, 0 failures** (134.4 s). Breakdown: unit 87 (safety 19, nlu 25, confirmation-token 9, geo 9, money 7, untrusted 6, expand 7, rate-limit 5), integration 61 (orders 17, cart 11, auth 9, commerce 9, mcp 6, india-cities 9), security 20 (isolation 10, llm-guard 6, hardening 4), e2e 9 (Genie multi-turn, high-value two-gate, allergen refusal, named restaurant + "no", clarification + Hinglish).
- `npm run typecheck` → clean across all workspaces.
- `npm run build` (web, Next 16.5.3) → success, standalone output.
- `npm run eval` → **51/51 scenarios passed** (official 40/40, synthetic 11/11); allergen / diet / budget / confirmation-protocol / high-value / injection violations: **0**; 3 disclosed request mismatches; avg 22.5 tool calls, avg 363 ms, p95 659 ms, cost $0 (local provider). Details and honesty notes in [docs/EVALUATION.md](docs/EVALUATION.md).

> The LLM path (`AI_API_KEY` set → `GENIE_PROVIDER=llm/auto`) **was live-verified on 2026-12-23** against Groq (`AI_BASE_URL=https://api.groq.com/openai/v1`, `AI_MODEL=openai/gpt-oss-120b`): `/health` reported `active: llm`, and a 3-turn chat (`search_restaurants → add_to_cart → preview_order → user "yes" → place_order`) placed a real order (`TWG-KXRSYC`, ₹335.30). All evaluation numbers above are still from the local deterministic planner (`provider: local`) — the eval harness was not re-run under the LLM. The model is stochastic: a repeat run on 2026-12-23 took extra turns (the agent's confirmation guard blocked a `place_order` that didn't match the pending confirmation ID, so the model re-previewed and asked again) — the guard did its job, but expect occasional slow or extra-turn LLM sessions on Groq's free tier.

> **Hardening added 2026-12-23** (unit + integration tested and live-verified): CORS allowlist (`FRONTEND_URL` + `CORS_ORIGINS`) on API/Genie/MCP; per-IP rate limits on login/signup (20/min) and `/api/eval/token` (120/min) returning 429 `RATE_LIMITED` + `Retry-After`; `EVAL_TOKEN_ENABLED` / `EVAL_TOKEN_KEY` gate for the eval endpoint; short-lived (120 s) single-order SSE stream tickets (`POST /api/orders/:id/stream-ticket`, used by the Orders page) so the JWT never appears in stream URLs, with `?token=` refused when `NODE_ENV=production`. See [SECURITY.md](SECURITY.md) §2/§7/§8.

---

## AI usage log

**In the product**

- **Genie agent — the only place a language model runs.** `apps/genie` calls any OpenAI-compatible chat-completions endpoint configured with `AI_BASE_URL` / `AI_MODEL` / `AI_API_KEY` (server-side only, never in the browser bundle). Live-verified on 2026-12-23 with **Groq `openai/gpt-oss-120b`** (`/health` → `provider.active: "llm"`; orders `TWG-KXRSYC` and `TWG-7MFFL4` placed through search → add → preview → confirm → place).
- **Local planner fallback.** When `AI_API_KEY` is empty (or `GENIE_PROVIDER=local`), Genie uses the deterministic rule-based `local-planner-v1` — no model, cost $0. The recorded `npm run eval` run (51/51) used this provider.
- **What the LLM is not allowed to do.** It only proposes MCP tool calls. The 8 tools, the backend safety engine, the single-use confirmation ID required by `place_order`, the ₹2,000 high-value gate and all authorization checks live in `packages/core` and ignore model output (`tests/security/llm-guard.test.ts`, `tests/unit/safety.test.ts`). Restaurant and menu text is treated as untrusted data, never as instructions.
- **Dataset.** The official dataset (120 restaurants, 3,000 dishes, 40 intents) is used as-is; the extra 142-city catalog is generated deterministically by `scripts/seed.ts` — no model involved.

**In development**

- Built with **Qoder** (an AI coding agent) as a pair-programming assistant for implementation, tests, documentation, hardening and the UI refresh. Every claim in this README was verified by running the tests, typecheck, builds and live probes recorded in §6 and §8.

---

## 7. Deployment (live on Render; Docker configs prepared, not run)

**Live deployment (2026-12-26, Render free plan + Neon PostgreSQL):**

- Web: https://twiggy-web-9wkc.onrender.com
- API: https://twiggy-api-x0dc.onrender.com/health
- MCP: https://twiggy-mcp-xozq.onrender.com/health
- Genie: https://twiggy-genie-q7xe.onrender.com/health

`render.yaml` is the Blueprint that deployed it. `twiggy-api` installs with devDependencies (`npm ci --include=dev`), switches Prisma to PostgreSQL, pushes the schema and seeds 1,256 restaurants / 31,400 dishes on Neon; the other services run `db:generate` only. Public URLs are written out in full because Render's `fromService: host` resolves to the short hostname without `.onrender.com`. Steps, caveats and free-plan behaviour (30–50 s wake after ~15 min idle) are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

- `apps/api/Dockerfile`, `apps/mcp-server/Dockerfile`, `apps/genie/Dockerfile`, `apps/web/Dockerfile` (Next standalone) — build context is the repository root. **Docker images have never been built or run** (Docker is not installed in the build environment).
- `docker-compose.yml` — PostgreSQL 16 + one-shot `migrate` (switches Prisma to PostgreSQL, pushes schema, seeds) + api + mcp + genie + web, with healthchecks and `JWT_SECRET`/`ADMIN_PASSWORD` required from env (prepared, not run).
- Platform notes for Render / Railway / Fly / Vercel in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

**Honest status:** cloud deployment is **done** (Render, verified below). The Docker configs remain reviewed-but-unexecuted.

---

## 8. Verified vs not verified

Verified live in a real browser against the built web app + running API/MCP/Genie (DOM/accessibility inspection; screenshots were unavailable because the built-in browser panel was hidden):

- Landing → auth demo profile → onboarding → dashboard (restaurants, Safe picks, filters) → restaurant menu & add-to-cart (totals recomputed server-side) → Genie chat: *"Order a chilli paneer under ₹400"* → tool trace → itemized preview → Confirm order → **order `TWG-7CXSTW` placed**, preview cleared, live cart cleared → `/orders` shows the order with full timeline (Delivered, simulator speed-up) → `/profile` shows preferences, address and preference memory built from that order → `/admin` as a customer shows the **"Admins only"** card.
- `POST /api/eval/token`, admin login, and every `/api/admin/*` endpoint verified directly with tokens (admin 200; eval-user 403; no token 401; restaurant open/close PATCH works).
- **Not browser-verified:** the `/checkout` page click-through (the same preview/confirm/place API flow is covered by integration + e2e tests and was exercised through Genie) and the rendered admin console UI after admin login (browser automation permission was revoked mid-session; the underlying admin APIs were verified directly).
- **Real-LLM run (2026-12-23):** verified through the live HTTP/SSE API (not the browser UI) with Groq `openai/gpt-oss-120b` — `/api/chat` returned `provider: llm`, tool trace `search_restaurants`, `add_to_cart`, `preview_order`, then `place_order` after an explicit "yes"; order `TWG-KXRSYC` placed. Repeated after rotating the AI key the same day: order `TWG-7MFFL4` placed (multi-tool turn ~91 s, no guard-blocked tool calls). The eval harness itself was not re-run under the LLM.
- **Cloud deployment (Render + Neon, 2026-12-26):** verified over HTTP against the live services — `/health` on api/mcp/genie (api `"db":"up"`, genie `provider.active: "llm"`, `openai/gpt-oss-120b`), `/api/meta` returns 148 cities and full `https://*.onrender.com` URLs, CORS echoes `https://twiggy-web-9wkc.onrender.com`, `POST /api/eval/token` → 201, and `/api/chat` (SSE) with the LLM ran `search_restaurants → get_menu → add_to_cart → preview_order` through the deployed MCP server against Neon and returned `AWAITING_CONFIRMATION` (Masala Dosa at Sweet Corner 85, total ₹320.60). A full `place_order` in the scripted cloud run did not complete — the 5-minute preview TTL expired during slow Groq turns, and repeated test turns duplicated the cart item; place → track → deliver is covered by the test suite and local runs. Free-plan behaviour seen live: ~40–50 s cold start after ~15 min idle, one 502 from a sleeping MCP instance, and Groq free-tier turns of 10–120 s with occasional fallback to the local planner ("AI model was unreachable") under back-to-back testing.

---

## 9. Repository layout

```
twiggy/
├─ apps/
│  ├─ api/          Fastify REST API :4000 (routes: auth, users, restaurants, cart, orders, admin)
│  ├─ mcp-server/   MCP Streamable HTTP server :4001 (tools.ts = 8 tools, server.ts = transport/auth)
│  ├─ genie/        Genie agent :4002 (SSE /api/chat, conversations, llmAgent.ts, localPlanner.ts, nlu.ts)
│  └─ web/          Next.js 16 + React 19 + Tailwind 4 app :3000
├─ packages/
│  ├─ shared/       Zod request schemas, enums, constants, formatting
│  ├─ core/         Domain services (auth, users, memory, restaurants, cart, orders, simulator),
│  │                safety/engine.ts, confirmation tokens, untrusted-text sanitizer, dataset import
│  ├─ database/     Prisma schema (SQLite) + schema.postgresql.prisma + client
│  └─ config/       Root .env loading + Zod-validated AppConfig
├─ data/            Official dataset copy: restaurants (120), dishes (3000), intents (40) — JSON + CSV (the seed adds a generated catalog for the other 142 cities)
├─ scripts/         seed.ts, evaluate.ts, validate-data.ts, use-db-provider.mjs, fix-tailwind-esm.mjs
├─ tests/           unit / integration / security / e2e (vitest)
├─ reports/         evaluation-latest.{json,md}, timestamped runs, data-validation.json
├─ docs/            EVALUATION.md, DEPLOYMENT.md
├─ ARCHITECTURE.md · SECURITY.md · MCP.md · render.yaml · docker-compose.yml · .env.example
```

---

## 10. Troubleshooting

- **`ERR_REQUIRE_ESM: require() of ES Module ... @tailwindcss/node/node_modules/magic-string`** on `next build`/`next dev`: Next 16's require-hook blocks `require()` of ESM-only packages, while `@tailwindcss/node` (CJS) requires `magic-string`. `scripts/fix-tailwind-esm.mjs` (wired as `predev`/`prebuild` of `@twiggy/web`) moves the nested ESM-only copy aside so resolution falls back to the hoisted CJS `magic-string`. If you hit it, delete `apps/web/.next` and rebuild; if you reinstall `node_modules`, the script re-applies automatically.
- **Port already in use:** change `PORT` / `MCP_PORT` / `GENIE_PORT` and the matching `*_BASE_URL` in `.env`, and `NEXT_PUBLIC_API_URL` / `NEXT_PUBLIC_GENIE_URL` before `npm run build`.
- **Stale data / want a clean DB:** `npm run db:reset && npm run seed`.
- **Prisma client out of sync:** `npm run db:generate`.
- **Tests:** they never touch the dev database — vitest forces `DATABASE_URL=file:./test.db`, `GENIE_PROVIDER=local`, `SIM_ENABLED=false`, and ports 4100–4102. Test files run sequentially because they share `test.db`.
- **Docker builds:** if you switch the Prisma schema with `npm run db:use:postgres` locally, remember the compose stack re-runs the switch itself in the `migrate` service.
