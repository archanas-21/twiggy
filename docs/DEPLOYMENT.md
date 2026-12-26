# TWIGGY Deployment

> **Honest status (updated 2026-12-26).** The **Render Blueprint is live**: https://twiggy-web-9wkc.onrender.com (API `twiggy-api-x0dc.onrender.com`, MCP `twiggy-mcp-xozq.onrender.com`, Genie `twiggy-genie-q7xe.onrender.com`) on Render's free plan with a Neon PostgreSQL database. The Docker files and `docker-compose.yml` remain **unexecuted** — no `docker build` or `docker compose up` has ever been run. §6 lists exactly what was verified; §4.4 records what the real deploy needed.

---

## 1. What is in the repo

| File | Purpose |
| --- | --- |
| `docker-compose.yml` | Full production-like stack: PostgreSQL 16 + one-shot `migrate` + `api` + `mcp` + `genie` + `web` (`name: twiggy`). |
| `apps/api/Dockerfile` | Fastify REST API image (build context: **repo root**). |
| `apps/mcp-server/Dockerfile` | MCP Streamable HTTP server image (context: repo root). |
| `apps/genie/Dockerfile` | Genie agent image (context: repo root). |
| `apps/web/Dockerfile` | Multi-stage Next.js standalone image (context: repo root). |
| `render.yaml` | Render Blueprint (repo root): free-plan `twiggy-api`, `twiggy-mcp`, `twiggy-genie`, `twiggy-web` + shared env group + `fromService` URLs; needs an external managed PostgreSQL (`DATABASE_URL`). See §4.4. |
| `.dockerignore` | Excludes `node_modules`, `.next`, `dist`, `.env*`, `*.db*`, `tests`, `reports`, `docs`, `vitest.config.ts`, `.git`, logs. |
| `packages/database/prisma/schema.postgresql.prisma` | PostgreSQL variant of the Prisma schema. |
| `scripts/use-db-provider.mjs` | Rewrites the active Prisma schema provider (`sqlite` ↔ `postgresql`); also `npm run db:use:postgres` / `db:use:sqlite`. |

All four backend Dockerfiles follow the same pattern: `node:22-bookworm-slim` + `openssl`/`ca-certificates`, copy workspace manifests, `npm ci`, copy `tsconfig.base.json`, `packages/`, the app, `scripts/`, `data/`, run `npm run db:generate`, set `NODE_ENV=production` and the service port, start with `npm run start -w @twiggy/<app>` (tsx from TypeScript sources). The web image builds with `next build` (standalone output) and runs `node apps/web/server.js`.

---

## 2. Docker Compose

### 2.1 Run it

```bash
cd twiggy
cp .env.example .env
# edit .env:
#   JWT_SECRET=<at least 32 random characters>     (required by compose: ${JWT_SECRET:?…})
#   ADMIN_PASSWORD=<strong password>               (required by compose: ${ADMIN_PASSWORD:?…})
#   POSTGRES_PASSWORD=<strong password>            (defaults to "twiggy" — change it)
#   AI_API_KEY=<optional>                          (empty → Genie uses the local planner)
#   NEXT_PUBLIC_API_URL / NEXT_PUBLIC_GENIE_URL    (public URLs of api/genie as seen by the browser)
docker compose up --build
```

`docker-compose.yml` **refuses to start** with an empty `JWT_SECRET` or `ADMIN_PASSWORD` because they are interpolated as `${VAR:?message}`.

### 2.2 Services

| Service | Image / build | Port (host → container) | Depends on | Notes |
| --- | --- | --- | --- | --- |
| `postgres` | `postgres:16-alpine` | `${POSTGRES_PORT:-5432} → 5432` | — | Volume `twiggy_pgdata`; `pg_isready` healthcheck. The host port mapping is for local inspection only — remove it in real deployments. |
| `migrate` | `apps/api/Dockerfile` | — | `postgres` healthy | One-shot, `restart: "no"`. Runs `node scripts/use-db-provider.mjs postgresql && npm run setup` (switch Prisma to PostgreSQL, generate client, `prisma db push`, seed 1,256 restaurants / 31,400 dishes across 148 Indian cities — 120 official + generated catalog — + admin). Exits 0. |
| `api` | `apps/api/Dockerfile` | `4000 → 4000` | `migrate` completed successfully | Env: `DATABASE_URL`, `JWT_*`, `ADMIN_*`, `API_BASE_URL`, `MCP_BASE_URL`, `GENIE_BASE_URL`, `FRONTEND_URL`, `SIM_*`, `HIGH_VALUE_THRESHOLD`, `CONFIRMATION_TTL_SECONDS`, `DELIVERY_FEE`, `PACKAGING_FEE`, `TAX_RATE`. Healthcheck `GET /health`. |
| `mcp` | `apps/mcp-server/Dockerfile` | `4001 → 4001` | `api` healthy | `MCP_PORT=4001`, `API_BASE_URL=http://api:4000`. Healthcheck `GET /health`. |
| `genie` | `apps/genie/Dockerfile` | `4002 → 4002` | `api` healthy, `mcp` healthy | `GENIE_PORT=4002`, `API_BASE_URL=http://api:4000`, `MCP_BASE_URL=http://mcp:4001`, `GENIE_PROVIDER`, `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL`, `FRONTEND_URL`. Healthcheck `GET /health`. |
| `web` | `apps/web/Dockerfile` | `3000 → 3000` | `api` healthy, `genie` healthy | `NEXT_PUBLIC_API_URL` / `NEXT_PUBLIC_GENIE_URL` are **build args** (baked into the browser bundle) — rebuild the image if they change. |

Once up (expected, not executed here):

- Web `http://localhost:3000` · API `http://localhost:4000/health` · MCP `http://localhost:4001/mcp` (POST, `Authorization: Bearer <JWT>`) · Genie `http://localhost:4002/health`

### 2.3 Build images individually

```bash
docker build -f apps/api/Dockerfile        -t twiggy-api   .
docker build -f apps/mcp-server/Dockerfile -t twiggy-mcp   .
docker build -f apps/genie/Dockerfile      -t twiggy-genie .
docker build -f apps/web/Dockerfile        -t twiggy-web   \
  --build-arg NEXT_PUBLIC_API_URL=https://api.example.com \
  --build-arg NEXT_PUBLIC_GENIE_URL=https://genie.example.com .
```

Remember: the build context is the repository **root** (the images copy `packages/` and `data/` from it).

---

## 3. Environment matrix

All variables are validated on boot by `@twiggy/config` (Zod). `.env.example` is the canonical list.

| Variable | Needed by | Production guidance |
| --- | --- | --- |
| `NODE_ENV=production` | api, mcp, genie, web | Required in production; enables the dev-secret guard. |
| `DATABASE_URL` | api, mcp (shared DB) | `postgresql://user:pass@host:5432/db?schema=public` in production. SQLite (`file:./dev.db`) is for local dev only. |
| `JWT_SECRET` | api, mcp | ≥ 32 random characters. **Boot fails** if left at the dev default with `NODE_ENV=production`. |
| `JWT_EXPIRES_IN` | api | Default `7d`; shorten for production (no refresh/revocation yet). |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | `migrate` (seed) | Seeded admin account. Use a strong unique password; never the `.env.example` default. |
| `PORT`, `MCP_PORT`, `GENIE_PORT` | respective services | 4000 / 4001 / 4002 by default. |
| `API_BASE_URL`, `MCP_BASE_URL`, `GENIE_BASE_URL` | api, mcp, genie | Public (or internal) URLs of each service. `genie` must reach `mcp` (`MCP_BASE_URL`); `mcp` uses `API_BASE_URL` for nothing ordering-related but keep them consistent. |
| `FRONTEND_URL` | api, mcp, genie | Public web origin — the only browser origin allowed by CORS by default (add more via `CORS_ORIGINS`; see §3). |
| `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_GENIE_URL` | web (build time) | Public URLs the browser calls. Baked at build → set before `npm run build` / `docker build --build-arg`. |
| `GENIE_PROVIDER` | genie | `auto` (default: LLM if `AI_API_KEY` is set, else local), `llm`, or `local`. |
| `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL` | genie only | Server-side secret. Any OpenAI-compatible endpoint; default base URL is Gemini's OpenAI-compat endpoint, default model `gemini-2.5-flash`. Empty → local deterministic planner (labelled `provider: local`). **Never** expose in the browser bundle. |
| `SIM_ENABLED`, `ORDER_SIM_TICK_MS`, `ORDER_SIM_SPEEDUP` | api | Background order-lifecycle simulator. `SIM_ENABLED=false` in environments where you don't want automatic progression. |
| `DELIVERY_FEE`, `PACKAGING_FEE`, `TAX_RATE`, `TRAVEL_SPEED_KMH`, `DISPATCH_BUFFER_MINUTES`, `MAX_DELIVERY_RADIUS_KM`, `MAX_QTY_PER_ITEM`, `HIGH_VALUE_THRESHOLD`, `CONFIRMATION_TTL_SECONDS` | api (and mcp via `@twiggy/config`) | Commerce/safety rules. Defaults: 25, 10, 0.05, 20, 3, 25, 20, 2000, 300. |
| `CORS_ORIGINS` | api, mcp, genie | Extra browser origins allowed besides `FRONTEND_URL` (comma-separated). Outside production `http://localhost:3000` / `http://127.0.0.1:3000` are also allowed. |
| `AUTH_RATE_LIMIT_PER_MINUTE` | api | Per-IP limit on `/api/auth/login` + `/api/auth/signup` (default 20; `0` disables; in-memory per process). |
| `EVAL_TOKEN_RATE_LIMIT_PER_MINUTE` | api | Per-IP limit on `/api/eval/token` (default 120). |
| `EVAL_TOKEN_ENABLED`, `EVAL_TOKEN_KEY` | api (and `npm run eval`) | Set `EVAL_TOKEN_ENABLED=false` to disable `/api/eval/token` in a public deployment, or set `EVAL_TOKEN_KEY` so the endpoint requires an `x-eval-key` header (the eval harness sends it automatically from the same env). |

Only `NEXT_PUBLIC_*` variables ever reach the browser. `JWT_SECRET`, `AI_API_KEY`, `DATABASE_URL`, `ADMIN_PASSWORD` stay server-side.

---

## 4. Platform notes (not executed)

A single container can't host all four services cleanly on most PaaS free tiers; the simplest managed layout is **4 services + 1 managed PostgreSQL**.

### 4.1 Render / Railway / Fly.io — backend services + managed Postgres

1. Provision a managed PostgreSQL instance; copy its connection string into `DATABASE_URL`.
2. Create a one-off job (or run once from a shell) with the repo checkout:
   ```bash
   node scripts/use-db-provider.mjs postgresql
   npm run setup          # prisma generate + db push + seed dataset & admin
   ```
   On platforms without a one-off job, run the same command as a pre-deploy/release command.
3. Deploy three services from the same repository (Dockerfile path relative to repo root, or build command `npm ci && npm run db:generate`):
   - **api** — Dockerfile `apps/api/Dockerfile`, port 4000, health `/health`
   - **mcp** — Dockerfile `apps/mcp-server/Dockerfile`, port 4001, health `/health`, env `MCP_BASE_URL=https://<mcp-public-host>` (single public URL, no path suffix)
   - **genie** — Dockerfile `apps/genie/Dockerfile`, port 4002, health `/health`, env `MCP_BASE_URL=https://<mcp-public-host>`, `API_BASE_URL=https://<api-public-host>`, `GENIE_PROVIDER=auto`, `AI_API_KEY` (secret)
4. Set the env matrix from §3 on each service. `API_BASE_URL`/`GENIE_BASE_URL`/`FRONTEND_URL` should be the public HTTPS URLs so generated metadata and links are correct.
5. **SSE:** `/api/chat` (Genie → browser) and `/api/orders/:id/stream` (API → browser) are Server-Sent Events. Disable proxy response buffering and set generous read timeouts for those paths (see §5).

### 4.2 Vercel — web only

- Import the repo with **Root Directory** `apps/web` (Next.js 16, standalone output is also fine on Vercel's default builder).
- Env: `NEXT_PUBLIC_API_URL=https://<api-public-host>`, `NEXT_PUBLIC_GENIE_URL=https://<genie-public-host>` (set for Production/Preview as needed — they are inlined at build time).
- The API, MCP and Genie servers stay on the backend platform (Vercel serverless is not used for them here).

### 4.3 Static web behind the same host / reverse proxy

- Terminate TLS at the proxy; route `/api/*` → api `:4000` and Genie paths → genie `:4002`, or expose `api.` and `genie.` subdomains. Set `NEXT_PUBLIC_*` accordingly **before building** `apps/web`.
- SSE needs: `proxy_buffering off; proxy_cache off; proxy_read_timeout 3600s;` (e.g. nginx) for the chat and order-stream paths.
- The order stream authenticates with a 120 s ticket in the query string (`?ticket=`, minted per order via `POST /api/orders/:id/stream-ticket`) — the long-lived JWT is refused in the URL when `NODE_ENV=production`. Tickets are short-lived and order-scoped, but still make sure proxy/access logs do not retain query strings.

### 4.4 Render Blueprint — one-click stack (`render.yaml`, **not executed**)

`render.yaml` at the repo root defines all four services on Render's free plan (region `singapore`) and wires their URLs together with `fromService` (`property: host`). The app normalizes bare hosts to `https://…` (`packages/config` `normalizeUrl`, `apps/web/src/lib/api.ts` `httpUrl`), and in production the MCP/Genie servers bind the injected `PORT` when `MCP_PORT`/`GENIE_PORT` are unset, as does `next start`.

1. **Create the database.** Create a free PostgreSQL database (Neon or Supabase) and copy the **direct (non-pooled)** connection string, e.g. `postgresql://USER:PASSWORD@ep-xxx.region.aws.neon.tech/neondb?sslmode=require`.
2. **Push the repo to GitHub** (public).
3. **Render → New + → Blueprint** → pick the repo → Render reads `render.yaml` and prompts for the `sync:false` values:
   - `DATABASE_URL` (shared group `twiggy-shared`) — the PostgreSQL URL from step 1
   - `JWT_SECRET` (shared) — ≥ 32 random characters
   - `ADMIN_PASSWORD` (api) — strong password for the seeded `admin@twiggy.app` admin
   - `AI_API_KEY` (genie) — optional; Groq key (blueprint sets `AI_BASE_URL=https://api.groq.com/openai/v1`, `AI_MODEL=openai/gpt-oss-120b`, `GENIE_PROVIDER=auto`). Empty → Genie falls back to the local planner.
4. **Apply.** `twiggy-api`'s build runs `node scripts/use-db-provider.mjs postgresql && npm run setup` (switch Prisma to PostgreSQL, generate client, `db push`, seed 1,256 restaurants / 31,400 dishes + admin). The other services only run `db:generate`.
5. **Smoke test:** `https://<api-host>/health`, `https://<mcp-host>/health`, `https://<genie-host>/health` (expect `provider.active: "llm"` if `AI_API_KEY` is set, else `"local"`), open `https://<web-host>` in an incognito window, click **Demo profile**, and place a small order.

Notes and caveats:

- **Free-plan behaviour:** services spin down after ~15 minutes without traffic; the first request afterwards takes roughly 30–60 s to wake. Free instance hours are pooled per workspace (750 h/month) — four free services that are kept warm 24/7 will exhaust that, so let them sleep.
- **`/api/eval/token` stays enabled** (default) because the web **Demo profile** button depends on it; it is rate-limited (120/min per IP) and creates isolated users only. Set `EVAL_TOKEN_ENABLED=false` later if you no longer want it.
- **Cold start of the web app:** `next start` (standalone output) prints a harmless warning on Render; the server still boots.
- **PostgreSQL path:** the Prisma PostgreSQL schema (`npm run db:use:postgres`) and the seed were exercised only against SQLite in the build environment; the first Render deploy is the first real PostgreSQL run. If `db push` complains about `sslmode`, append `?sslmode=require` to `DATABASE_URL`.
- **URL wiring (fromService gotcha):** Render's `fromService: host` resolves to the short hostname without the `.onrender.com` suffix (e.g. `twiggy-api-x0dc`), which breaks CORS and browser API calls. `render.yaml` therefore hard-codes the full `https://*.onrender.com` URLs; update them if a service is recreated with a new suffix.
- **Untested config:** `render.yaml` follows Render's Blueprint format but was never applied from here. If Render rejects a field or a host differs from expectations, fix the blueprint/dashboard and note it in the README.
- **Alternative:** Vercel for the web app (§4.2) + Render/Railway/Fly for the three backend services; then `FRONTEND_URL` must be the Vercel origin.

---

## 5. Production checklist (beyond the compose file)

The `SECURITY.md` §8 "Known limitations" list maps directly to these items:

- [ ] **Rotate secrets.** Strong `JWT_SECRET` (≥ 32 chars), strong `ADMIN_PASSWORD`, strong `POSTGRES_PASSWORD`; never commit `.env`.
- [x] **Restrict CORS** — built in: api/genie/mcp only echo `Access-Control-Allow-Origin` for `FRONTEND_URL` + `CORS_ORIGINS` (localhost:3000 also allowed outside production). Set `CORS_ORIGINS` if the browser calls from other origins.
- [x] **Rate limiting** — built in (in-memory, per IP): login/signup 20/min (`AUTH_RATE_LIMIT_PER_MINUTE`), eval token 120/min (`EVAL_TOKEN_RATE_LIMIT_PER_MINUTE`). Single-process only; Fastify `trustProxy` is not enabled, so behind a proxy confirm `request.ip` / add a gateway limiter when scaling out.
- [x] **Protect or disable `POST /api/eval/token`** — set `EVAL_TOKEN_ENABLED=false`, or set `EVAL_TOKEN_KEY` to require an `x-eval-key` header (the eval harness sends it). Default is open for evaluation/demo.
- [ ] **Shorter JWTs.** No refresh/revocation yet; logout is client-side. Lower `JWT_EXPIRES_IN`.
- [ ] **TLS** terminated at the proxy/platform.
- [ ] **DB backups** and migrations: compose uses `prisma db push`; for a long-lived production DB switch to `prisma migrate` workflows.
- [ ] **Remove the `postgres` host port mapping** in compose (or firewall it).
- [ ] **Verify `/admin`** is only reachable with an ADMIN token (API is authoritative; UI check is cosmetic).
- [x] **SSE auth** — the web order stream uses short-lived 120 s `?ticket=` tickets (per order + user); `?token=` with the JWT is refused in production. Still configure `proxy_buffering off` (see §4.3) and avoid logging query strings.
- [ ] **AI key** (`AI_API_KEY`) set as a server-side secret only on Genie; if unset, Genie runs the local planner and reports `provider: local`.
- [ ] **Smoke test after deploy:** `GET /health` on api/mcp/genie, `POST /api/eval/token` (with `x-eval-key` if configured), `tools/list` on `/mcp`, one Genie chat turn, `npm run eval` against the deployed URLs (`API_BASE_URL` / `MCP_BASE_URL` / `GENIE_BASE_URL` override).

---

## 6. What was actually verified in this environment

- `npm test` → 18 files, 177 tests passed (unit, integration, security, e2e) against an isolated `test.db` and ports 4100–4102.
- `npm run typecheck` → clean across all workspaces.
- `npm run build` (web, Next 16.5.3) → success, standalone output.
- `npm run eval` → 51/51 scenarios (see [EVALUATION.md](EVALUATION.md)).
- Live local run of the built web app + API + MCP + Genie on `:3000/:4000/:4001/:4002` (see README §8).
- Real-LLM run on 2026-12-23: Genie live-verified against Groq `openai/gpt-oss-120b` (full search → add → preview → confirm → place order through `/api/chat`), and repeated after key rotation (order `TWG-7MFFL4`, no guard-blocked tool calls).
- Hardening verified live on 2026-12-23: CORS echoed only for `http://localhost:3000` (none for `https://evil.example`) on API/Genie/MCP; `/api/auth/login` returned 401 ×20 then 429 `RATE_LIMITED` with `Retry-After`; REST order flow + `POST /api/orders/:id/stream-ticket` + `?ticket=` SSE stream → 200, ticket-as-bearer → 401.
- **Not executed:** any Docker build/run.
- **Cloud deployment (2026-12-26) — Render Blueprint + Neon PostgreSQL, live:**
  - URLs: web https://twiggy-web-9wkc.onrender.com · api https://twiggy-api-x0dc.onrender.com · mcp https://twiggy-mcp-xozq.onrender.com · genie https://twiggy-genie-q7xe.onrender.com
  - Blueprint fixes found during the real deploy: (1) `npm ci --include=dev` — `NODE_ENV=production` in the env group makes `npm ci` skip devDependencies (`prisma`, `tsx`, `typescript`, `tailwindcss`); (2) the Prisma provider switch regex matched a header comment instead of the datasource line — fixed and `schema.postgresql.prisma` now actually contains `provider = "postgresql"`; (3) `fromService: host` resolves to the short hostname without `.onrender.com` (e.g. `twiggy-api-x0dc`), so `render.yaml` hard-codes the full public URLs (update them if a service is recreated). `NODE_VERSION=22` is pinned.
  - Changes to `render.yaml` only take effect after **Blueprint → Manual sync** on the Render dashboard (a Manual Deploy re-deploys the old config).
  - Verified over HTTP on the live stack: `/health` on api/mcp/genie (api `"db":"up"`; genie `provider.active: "llm"`, `openai/gpt-oss-120b`), `/api/meta` → 148 cities + full URLs, CORS echoes the web origin, `POST /api/eval/token` 201, `/api/chat` SSE with the LLM ran `search_restaurants → get_menu → add_to_cart → preview_order` through the deployed MCP against Neon → `AWAITING_CONFIRMATION` (Masala Dosa at Sweet Corner 85, ₹320.60).
  - Not completed in the scripted cloud run: `place_order` (the 5-minute preview TTL expired during slow Groq turns; repeated test turns duplicated the cart item) — place → track → deliver is covered by the test suite and local runs.
  - Free-plan behaviour observed live: ~40–50 s cold start after ~15 min idle; one 502 when Genie called a sleeping MCP instance; Groq free-tier turns took 10–120 s and occasionally fell back to the local planner ("AI model was unreachable") under back-to-back testing.
