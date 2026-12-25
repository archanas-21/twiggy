# TWIGGY Architecture

Four small services, one shared domain core, one database. Everything that decides money, safety or authorization lives in `packages/core` — the API and the MCP server call the same functions, so there is no "agent path" that bypasses backend rules.

```
                    ┌───────────────────────────────┐
                    │         apps/web :3000        │
                    │  Next.js 16 · React 19 · TW 4 │
                    └───────┬───────────────┬───────┘
             REST (Bearer)  │               │  SSE (Bearer)
                            ▼               ▼
              ┌──────────────────┐   ┌──────────────────────┐
              │  apps/api :4000  │   │  apps/genie :4002    │
              │  Fastify + Zod   │   │  Fastify · SSE chat  │
              │  auth/users/     │   │  localPlanner.ts OR  │
              │  restaurants/    │   │  llmAgent.ts (OpenAI │
              │  cart/orders/    │   │  compatible)         │
              │  admin           │   └──────────┬───────────┘
              └────────┬─────────┘              │ MCP Streamable HTTP
                       │                        │ (same user JWT)
                       │                        ▼
                       │            ┌──────────────────────────┐
                       │            │  apps/mcp-server :4001   │
                       │            │  POST /mcp · Bearer JWT  │
                       │            │  8 tools (Zod schemas)   │
                       │            └──────────┬───────────────┘
                       ▼                       ▼
              ┌──────────────────────────────────────────────┐
              │             packages/core                    │
              │  authService · userService · memoryService   │
              │  restaurantService · cartService ·           │
              │  orderService (preview/place/cancel/track) · │
              │  simulatorService · safety/engine ·          │
              │  confirmation tokens · untrusted sanitizer   │
              └──────────────────────┬───────────────────────┘
                                     ▼
                        packages/database (Prisma)
                        SQLite dev.db  →  PostgreSQL prod
```

## Workspaces

| Package | Responsibility |
| --- | --- |
| `packages/config` | Loads the repo-root `.env` (never overrides already-set env vars, so tests can inject their own) and validates it with Zod into a frozen `AppConfig`. Refuses to boot in production with the default dev `JWT_SECRET`. |
| `packages/shared` | Single source of truth for Zod request schemas, enums (`DIETS`, `ALLERGENS`, `ORDER_STATUSES`, `ACTIVE_ORDER_STATUSES`, `CANCELLABLE_ORDER_STATUSES`), error codes, city centres, `formatINR`. |
| `packages/database` | Prisma client (`schema.prisma` = SQLite, `schema.postgresql.prisma` = PostgreSQL; switch with `npm run db:use:postgres`). |
| `packages/core` | All business logic and safety. Pure helpers (`money.ts`, `geo.ts`, `untrusted.ts`, `safety/engine.ts`) plus DB-backed services. Also dataset validation/import (`data/dataset.ts`) and the in-process event bus (`events.ts`) used by SSE live order updates. |
| `apps/api` | Fastify REST API. Thin route layer: auth preHandlers (`requireAuth`, `requireAdmin`), Zod `parseWith`, calls into `@twiggy/core`, uniform `{ error: { code, message, allowed, details } }` envelope. |
| `apps/mcp-server` | MCP server using `@modelcontextprotocol/sdk`. Stateless Streamable HTTP: each `POST /mcp` verifies the Bearer JWT, builds a fresh `McpServer` bound to that user id, handles one JSON-RPC request with `enableJsonResponse: true`. `GET/DELETE /mcp` return 405 per the stateless spec. |
| `apps/genie` | Conversational agent + SSE transport (`POST /api/chat`), conversation persistence (`/api/conversations*`), provider resolution (`/api/provider`). Holds no ordering logic — only an MCP client (`mcpClient.ts`), an NLU pre-parser (`nlu.ts`), and two interchangeable planners (`localPlanner.ts`, `llmAgent.ts`). |
| `apps/web` | Next.js App Router client app. `lib/api.ts` handles REST + SSE parsing; `auth-provider.tsx` / `cart-provider.tsx` hold session and cart state; pages are client components that guard on the stored JWT. |

## Request flows

### 1. Authentication & identity

- `POST /api/auth/signup` → bcrypt hash (10 rounds), user + default profile + default address, returns `{ token, user }`.
- `POST /api/auth/login` → verifies bcrypt, returns `{ token, user }`. JWTs are HS256 (`jose`), sub = user id, claims `role`, `email`, `isEval`, expiry `JWT_EXPIRES_IN`.
- `POST /api/eval/token` body `{ diet, allergens, city, budget, [name] }` → creates a fresh isolated eval user (`isEval=true`) with a profile and default address and returns `{ token, userId, profile, address }`. The token works for every protected REST route and for the MCP server.
- Every protected route runs `requireAuth` → `verifyToken` → `request.user = { id, email, role, isEval }`. Every query is filtered by `userId = request.user.id`; ids in params are only ever looked up **within** that user's scope (a foreign order/cart/address/conversation id yields 404/403, never data). `requireAdmin` additionally demands `role === 'ADMIN'`.
- The MCP server derives the user **only** from the verified Bearer token; no tool accepts a user id.

### 2. Discovery & pricing

- `GET /api/restaurants` — filters: `q`, `cuisine`, `vegOnly`, `jainOnly`, `maxPrice`, `minRating`, `maxEtaMinutes`, `openNow`, `sortBy` (`relevance|rating|eta|price`), `limit`, `offset`, `city`. Each card includes distance from the user's default address, profile-aware ETA, price range, veg/Jain friendliness, dish count, and `safeDishCount` computed with the user's diet/allergen profile.
- `GET /api/restaurants/:id` and `/menu` — every dish is annotated with `safety: { allowed, reasons[], warnings[] }` from `evaluateDishSafety`.
- **ETA** (`geo.ts` + `restaurantService`): `eta = prepMinutes + max(4, ceil(distanceKm / TRAVEL_SPEED_KMH * 60)) + DISPATCH_BUFFER_MINUTES` (defaults: 20 km/h, 4 min floor, 3 min buffer). Distance is haversine from the user's default address to the restaurant; delivery is refused beyond `MAX_DELIVERY_RADIUS_KM` (25 km).
- **Money** (`money.ts`): all amounts use `decimal.js` (`Prisma.Decimal`) — never floats — and are rounded half-up to 2 decimals: `tax = round2(subtotal × TAX_RATE)`, `total = subtotal + DELIVERY_FEE + PACKAGING_FEE + tax` (defaults 25, 10, 5%).

### 3. Cart

- A user has one cart (`Cart` 1:1 `User`), holding items from a single restaurant. `POST /api/cart/items { dishId, quantity, mode: add|set, clearCart?, budget? }`, `PATCH /api/cart/items/:dishId`, `DELETE /api/cart/items/:dishId`, `DELETE /api/cart`.
- Adding to the cart re-runs the full safety checklist server-side (restaurant open, dish available, diet, Jain, allergens fail-closed, delivery radius, max qty, optional hard budget on the full total). Cross-restaurant adds fail with `CART_RESTAURANT_CONFLICT` unless `clearCart=true`.
- **Any cart mutation invalidates every ACTIVE confirmation for that user** (`invalidateActiveConfirmations`, called in the same transaction). Adding a new item, changing quantity, removing an item, clearing the cart, or asking for a fresh preview all make older confirmation IDs unusable.
- Cart responses include per-item `safety`, `warnings` (e.g. profile tightened and an item is now unsafe), totals and ETA — always recomputed from DB prices, never from client input.

### 4. Preview → confirmation ID → place (the ordering contract)

Implemented in `core/services/orderService.ts` and shared by REST and MCP:

1. **`previewOrder(userId, { addressId?, budget?, highValueConfirmation? })`**
   - Loads the cart, the address (must belong to the user), recomputes totals, re-validates every item against the current profile and restaurant state.
   - Hard budget check: if `budget` is provided and `total > budget` → `BUDGET_EXCEEDED` (no id issued). The profile's `budget` is a soft default for suggestions and is never used to silently raise an explicit budget.
   - High-value gate: if `total > HIGH_VALUE_THRESHOLD` (₹2,000) and `highValueConfirmation !== true` → returns `requires_extra_confirmation: true` **without** any confirmation ID. The caller must get an explicit extra confirmation from the user and call `preview_order` again with `high_value_confirmation=true`.
   - Otherwise: invalidates older ACTIVE confirmations for the user, generates a token with `randomBytes(32).toString('base64url')` (256 bits, 43 chars), stores only its SHA-256 hash (`OrderConfirmation.tokenHash`), sets `expiresAt = now + CONFIRMATION_TTL_SECONDS` (300 s), and binds the row to `userId`, `restaurantId`, `cartFingerprint` (SHA-256 over restaurant id + sorted `dishId:qty:unitPrice` lines + subtotal + total), `addressId` + `addressHash`, `subtotal`, `total`, `itemsCount`, `highValueAcknowledged`.
   - Returns `confirmation_id`, `expires_at`, `expires_in_seconds`, `single_use: true`, budget info, user constraints and a human message.
2. **`placeOrder(userId, { confirmationId })`**
   - Looks up the confirmation by `sha256(confirmationId)`. Rejects unknown (`CONFIRMATION_INVALID`), already used (`CONFIRMATION_USED`), invalidated (`CONFIRMATION_INVALIDATED`), expired (`CONFIRMATION_EXPIRED`), or not owned by this user (`CONFIRMATION_MISMATCH`).
   - Recomputes the cart state and compares fingerprint, total, address id/hash and user → any drift is `CONFIRMATION_MISMATCH`. Re-checks the high-value flag.
   - Inside a Prisma `$transaction`: atomically claims the confirmation with a guarded `updateMany({ where: { id, status: 'ACTIVE' } , data: { status: 'USED', usedAt } })` — only one concurrent request can win; the loser gets `CONFIRMATION_USED` (409). Then re-validates every dish's safety against the current profile (so a profile edit or an admin closing the restaurant between preview and place still blocks), creates the `Order` + `OrderItem` snapshots + initial `OrderStatusHistory('PLACED')`, links the confirmation to the order, and empties the cart.
   - Order numbers are `TWG-` + 6 random characters from a fixed alphabet (`randomInt`); on the rare collision inside the transaction a new one is generated (up to 6 attempts).

### 5. Order lifecycle & simulator

- Statuses: `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`, plus `CANCELLED` (allowed only while `PLACED`, `ACCEPTED` or `PREPARING`; `OUT_FOR_DELIVERY` onward → `ORDER_NOT_CANCELLABLE`). Each transition appends an `OrderStatusHistory` row with timestamp and note.
- `simulatorService` runs in the API process when `SIM_ENABLED=true`: every `ORDER_SIM_TICK_MS` (2000 ms) it scans active orders and advances them along the ETA fractions `0.06 / 0.22 / 0.55 / 1.0` of the order's ETA, scaled by `ORDER_SIM_SPEEDUP` (30×) — so a ~36 min order completes in about a minute of wall time in demo mode. Transitions use guarded `updateMany where status = <previous>` so they never overwrite a concurrent cancellation. Status: `GET /api/admin/simulator`, `GET /health`.
- Live updates: `GET /api/orders/:id/stream?ticket=<ticket>` (EventSource cannot send headers) is an SSE stream that emits `event: status` with `{ order }` whenever the order changes (in-process `events` emitter fed by the simulator, cancellations, and order creation). The ticket is minted per order by `POST /api/orders/:id/stream-ticket` (owner only; HS256 `purpose: order-stream`, bound to user + order, 120 s TTL) so the long-lived JWT never appears in a URL; `?token=` with the JWT is accepted outside production only, and `Authorization: Bearer` works for curl/tests. The Orders page fetches a ticket per active order, opens the stream, and refreshes on each event (re-minting a fresh ticket on reconnect until the order is no longer active).
- `GET /api/orders/:id` returns the order with items and a labelled `timeline` (done / current / cancelled steps) and remaining minutes.

### 6. Genie agent

`POST /api/chat { message, conversationId?, provider? }` → SSE stream. Events: `meta`, `state`, `tool_call`, `tool_result`, `delta`, `cart`, `preview`, `order`, `done` (terminal, includes the persisted message id, state, provider, model, toolCalls, latencyMs, cart, preview, order, needsUserResponse), `error`.

- **Agent state machine** (`Conversation.state` / `Conversation.context` JSON): accumulates the working "draft" (restaurant, items, stated budget, diet/allergen/ETA constraints from chat, pending preview with its confirmation id, active order id). Pending confirmations are stored as `pending: { kind: 'confirm' | 'high_value', ... }`, which maps to state `AWAITING_CONFIRMATION` / `AWAITING_HIGH_VALUE_CONFIRMATION`.
- **Two planners, same tool surface:**
  - `localPlanner.ts` (`provider: local`, model `local-planner-v1`): deterministic intent parsing via `nlu.ts` (dish/cuisine/restaurant lookup, budget, ETA, spice, diet/allergen keywords, quantity changes, "make it two", "remove X", "something cheaper", "what did I order last time", "track my order", Hinglish phrases, yes/no). It executes real MCP tool calls for every action and produces natural-language explanations from tool results.
  - `llmAgent.ts` (`provider: llm`): OpenAI-compatible chat-completions with streaming; the model's tool list is fetched from the MCP server (`tools/list`), tool calls are executed through the same MCP client with the user's JWT (max 7 steps per turn). `place_order` is only exposed to the model with the exact `confirmation_id` issued in the previous preview and only after the pending-confirm gate saw an explicit yes; the LLM's output is never treated as authorization — the backend re-validates everything.
  - `resolveProvider(pref)`: `local` unless (`GENIE_PROVIDER=llm/auto` and `AI_API_KEY` non-empty). `GET /api/provider` and the web badge show which one is active.
- **Profile + memory context:** each turn loads the user's strict profile (diet, allergens, city, soft budget) and the preference memory summary (favourites, last order, average spend). Chat constraints are **intersected** with the profile (they can tighten, never loosen). Memory is only used for personalization/suggestions, never to relax diet/allergen rules.
- **Confirmation flow:** recommendation → `add_to_cart` (may replace cart with `clear_cart` when switching restaurants, after telling the user) → `preview_order` → preview card shown → the user must reply explicitly ("yes", "confirm", "place it"…). Only then does the planner call `place_order` with the confirmation id from the preview. "No" keeps the cart. If the preview total is above ₹2,000 the preview has no id; Genie asks for a second explicit confirmation and only then calls `preview_order(high_value_confirmation=true)`.
- **Live tracking in chat:** "track my order" calls `track_order` and returns the status + timeline; "what did I order last time?" reads the memory/order history via a read-only path (`view_cart`/track/preview are MCP; history comes from the memory summary loaded into context).
- **Persistence:** every user message and assistant message (with `toolTrace` JSON and `meta` JSON containing cart/preview/order snapshots) is stored in `Message`; `GET /api/conversations/:id` replays a conversation with its previews and orders. Conversations are strictly per-user.

### 7. Preference memory

`memoryService.computeMemoryData(userId)` aggregates the user's own orders: order count, last order (id, number, restaurant, items, total), favourite restaurants/cuisines/dishes with counts, average order total. Stored in `UserPreference.data` and refreshed after each placed/cancelled order (Genie and REST). `GET /api/me/memory` returns `{ enabled, data, updatedAt }`; `DELETE /api/me/memory` deletes the row. It never stores or infers allergies or diet.

### 8. Admin

All under `requireAdmin`:

| Endpoint | Returns |
| --- | --- |
| `GET /api/admin/stats` | Users (total/eval/regular), restaurants (open/closed), dishes, orders (total, active, by status + labels, revenue, average order value), conversations, latest evaluation run summary, simulator status. |
| `GET /api/admin/orders?status&limit` | Recent orders with customer, restaurant, items preview, total, ETA, status, cancel reason. |
| `GET /api/admin/users?limit` | Users with role, eval flag, profile summary, order/conversation counts. |
| `GET /api/admin/restaurants?city&query` | Restaurants with open flag, dish counts, order counts. |
| `PATCH /api/admin/restaurants/:id { isOpen }` | Opens/closes a restaurant (closed restaurants immediately stop accepting cart adds and orders). |
| `GET /api/admin/evaluation?runId` | All evaluation runs + selected run with per-scenario results. |
| `GET /api/admin/simulator` | Simulator enabled/running/tickMs/speedup/ticks/lastTickAt/lastError. |

## Data model (Prisma)

`User` (1-1 `UserProfile`, 1-1 `Cart`, 1-1 `UserPreference`, 1-n `Address`, `Order`, `Conversation`, `OrderConfirmation`) · `Restaurant` 1-n `Dish`, `Order` · `Cart` 1-n `CartItem` (unique `[cartId, dishId]`) · `Order` 1-n `OrderItem` (denormalized snapshot: name, vegType, jainFriendly, allergens, spiceLevel, unitPrice, quantity, lineTotal), 1-n `OrderStatusHistory`, 0-1 `OrderConfirmation` · `OrderConfirmation` (tokenHash unique, userId, restaurantId, cartFingerprint, addressId, addressHash, subtotal, total, itemsCount, highValueAcknowledged, status ACTIVE|USED|INVALIDATED, expiresAt, usedAt, orderId) · `Conversation` 1-n `Message` · `EvaluationRun` 1-n `EvaluationResult`.

Dish allergen fields: `allergens` (JSON array string, **NULL = unknown → fail closed**) and `crossContamination` (JSON array string). Unknown or unparseable tokens also count as unknown.

## Frontend structure

- `app/layout.tsx` wraps `AuthProvider → CartProvider → AppHeader → main → SiteFooter`; `AppHeader` shows cart button with item count, user menu, log out.
- `lib/api.ts`: `apiFetch` (attaches Bearer, maps network/HTTP errors to `ApiError`), `genieFetch`, `streamChat` (POST + manual SSE block parser over `ReadableStream`).
- `components/ui.tsx`: shadcn-style primitives (Button with cva variants, Card, Badge, Alert, Tabs, Stat, EmptyState, SafetyPill, VegMark, Spinner…). Tailwind 4 with `@theme` tokens in `globals.css`.
- `/genie` is a three-pane layout (conversations · chat with tool trace · context: enforced constraints, pending preview with Confirm/Cancel, latest order, live cart). `/checkout` is a two-step state machine mirroring the API contract exactly (preview → optional high-value acknowledgement → confirmation ID → place).

## Why these choices

- **Shared core instead of duplicating rules:** one implementation of safety, pricing, confirmation; a bug fix applies equally to REST and MCP.
- **Stateless MCP transport:** each request builds a per-user server, so there are no shared sessions to leak between users and it works behind any load balancer.
- **Confirmation stored as a hash, claimed atomically:** leaking the database does not reveal usable tokens, and races cannot double-place an order.
- **Local planner alongside the LLM:** the system is fully demonstrable and testable with zero API keys and $0 cost, while the LLM path uses the exact same tools and server-side gates; the active provider is always displayed honestly.
