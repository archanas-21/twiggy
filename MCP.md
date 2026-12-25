# TWIGGY Remote MCP Server

`apps/mcp-server` is a real remote **Model Context Protocol** server built on the official `@modelcontextprotocol/sdk`, speaking **Streamable HTTP** with stateless JSON responses and per-user Bearer JWT authentication.

- **Endpoint:** `POST http://localhost:4001/mcp`
- **Auth:** `Authorization: Bearer <JWT>` — minted by `POST /api/auth/login` or `POST /api/eval/token` (API on `:4000`)
- **Transport:** Streamable HTTP, stateless, JSON responses (`sessionIdGenerator: undefined`, `enableJsonResponse: true`)
- **Tools:** exactly **8**

```
┌────────────┐  Streamable HTTP + Bearer JWT   ┌──────────────────┐   @twiggy/core   ┌──────────┐
│ Genie agent│ ──────────────────────────────▶ │ apps/mcp-server  │ ───────────────▶ │ SQLite / │
│ MCP clients│      POST /mcp (JSON-RPC)       │ :4001  tools.ts  │  same safety &   │ Postgres │
│ Inspector  │ ◀────────────────────────────── │ 8 tools, Zod     │  order services  │          │
└────────────┘   structuredContent / isError   └──────────────────┘                  └──────────┘
```

The MCP server does **not** reuse the REST API; it calls the same `@twiggy/core` domain services (`searchRestaurants`, `getMenu`, `addToCart`, `getCart`, `previewOrder`, `placeOrder`, `trackOrder`, `cancelOrder`) that the Fastify API uses, so pricing, safety and the confirmation protocol cannot drift between the two surfaces.

---

## 1. Transport & endpoints

| Method | Path | Behaviour |
| --- | --- | --- |
| `POST` | `/mcp` | JSON-RPC 2.0 request (`initialize`, `tools/list`, `tools/call`, …). Requires `Authorization: Bearer <JWT>`. Each request builds a **fresh `McpServer` bound to the verified user id**, handles the request, then closes — no sessions, no shared state between users. |
| `GET` | `/mcp` | `405 Method Not Allowed` (`Allow: POST`). Stateless server; no server-initiated SSE stream. |
| `DELETE` | `/mcp` | `405 Method Not Allowed`. No sessions to terminate. |
| `GET` | `/health` | `{ ok, service: "twiggy-mcp", transport: "streamable-http", mode: "stateless-json", endpoint: "/mcp", tools: [...8 names], time }` |
| `GET` | `/` | Self-describing metadata with a copy-paste `curl` example. |

Missing or invalid token on `POST /mcp` → HTTP `401` with `WWW-Authenticate: Bearer realm="twiggy-mcp"` and a JSON-RPC error (`-32001`). Token verification pins `HS256` (`verifyToken` in `@twiggy/core`), so `alg: none` and algorithm-swap tokens are rejected.

**CORS:** permissive (`Access-Control-Allow-Origin` reflects the request origin, `OPTIONS` → 204) so browser-based MCP clients and the MCP Inspector can connect during local/demo use. Restrict in production.

**Body limit:** 2 MB. Malformed JSON → JSON-RPC `-32700`; unexpected server errors → `-32603` (details logged server-side only).

---

## 2. Authentication & identity

1. Get a JWT from the REST API:

   ```bash
   # Fresh evaluation user (diet, allergens, city, budget) — unauthenticated by design
   TOKEN=$(curl -s -X POST http://localhost:4000/api/eval/token \
     -H "Content-Type: application/json" \
     -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":400}' \
     | node -pe 'JSON.parse(require("fs").readFileSync(0,"utf8")).token')
   ```

   or log in with `POST /api/auth/login` (`{"email","password"}`).

2. Send the token on every MCP request. The server derives `userId` from the JWT `sub` claim only. **No tool accepts a user id**, and tool handlers ignore any extra user-like argument a model might hallucinate.

3. Because identity is per-request, two clients with different tokens hitting `POST /mcp` concurrently get completely isolated carts, orders and confirmation tokens.

---

## 3. Talking to it with curl / the MCP Inspector

Every request needs three headers: `Authorization`, `Content-Type: application/json`, and `Accept: application/json, text/event-stream` (the SDK transport requires the client to accept both).

```bash
# List the tools
curl -s -X POST http://localhost:4001/mcp \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'

# Call a tool
curl -s -X POST http://localhost:4001/mcp \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"search_restaurants","arguments":{"query":"biryani","open_now":true}}}'
```

**MCP Inspector** (optional GUI): run `npx @modelcontextprotocol/inspector`, choose transport *Streamable HTTP*, URL `http://localhost:4001/mcp`, and add header `Authorization: Bearer <JWT>`.

**Programmatic client** (official SDK, exactly what `apps/genie/src/mcpClient.ts` and `tests/integration/mcp.test.ts` do):

```ts
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const transport = new StreamableHTTPClientTransport(new URL('http://localhost:4001/mcp'), {
  requestInit: { headers: { Authorization: `Bearer ${token}` } },
});
const client = new Client({ name: 'my-client', version: '1.0.0' });
await client.connect(transport);
const result = await client.callTool({ name: 'view_cart', arguments: {} });
console.log(result.structuredContent ?? JSON.parse(result.content[0].text));
```

The integration suite (`tests/integration/mcp.test.ts`, 6 tests) connects with this official client and exercises the full ordering flow over the real transport.

---

## 4. Result shape

Every tool declares `outputSchema: z.looseObject({ ok: z.boolean() })` and returns:

- **Success:** `structuredContent` = `{ ok: true, ...payload }` and the same JSON serialized as a single `text` content block. `isError` is absent.
- **Failure:** `isError: true`, `structuredContent` = `{ ok: false, error: { code, message, allowed: false, details? } }` — the same safety-error envelope the REST API uses. Errors are *returned as tool results* (not protocol errors) so an LLM can read the reason and code and explain or adapt.

Safety decisions, prices, ETA and order state always come from these tool responses. The backend never parses assistant prose.

Dataset text (restaurant descriptions, names) passes through `sanitizeUntrustedText()` before it is returned to any MCP client; 8 dataset descriptions contain embedded prompt-injection sentences and are flagged by `npm run validate:data`.

---

## 5. The 8 tools

| # | Tool | Annotations | Input (Zod) | What it does / returns |
| --- | --- | --- | --- | --- |
| 1 | `search_restaurants` | readOnly | `query?`, `city?` (`"*"` = all cities; default user's city), `cuisine?`, `veg_only?`, `jain_only?`, `max_price?`, `min_rating?`, `max_eta_minutes?`, `open_now?`, `sort_by?` (`relevance\|rating\|eta\|price`), `limit?` (1–20) | Profile-aware restaurant search: ETA (prep + travel + buffer) from the user's saved address, price range, open state, matched & top dishes, sanitized descriptions. |
| 2 | `get_menu` | readOnly | `restaurant_id`, `query?`, `safe_only?` | Full menu annotated **for this user**: per dish `allergens` (null = unknown), `allergen_info_status`, spice, Jain flag, and backend-computed `safe` + `blocked_reasons[]` from the safety engine. `safe_only=true` hides blocked dishes. |
| 3 | `add_to_cart` | destructive | `dish_id`, `quantity?` (0–50, default 1; `0` removes), `mode?` (`add` default increments, `set` replaces), `clear_cart?`, `budget?` (hard cap on full total) | Runs the full safety checklist (diet, Jain, allergens fail-closed, availability, closed restaurant, delivery radius, max qty, budget), enforces single-restaurant carts (`CART_RESTAURANT_CONFLICT` unless `clear_cart=true`), recomputes totals server-side, and **invalidates outstanding confirmation IDs**. |
| 4 | `view_cart` | readOnly | none | Current cart with server-recomputed subtotal, ₹25 delivery, ₹10 packaging, 5% GST, total, profile-aware ETA, per-item safety status and warnings (closed restaurant, delivery mismatch, soft budget). |
| 5 | `preview_order` | idempotent | `address_id?` (defaults to default address), `budget?` (hard cap on total), `high_value_confirmation?` | Re-validates cart + address + every dish, computes final totals/ETA, and issues a **single-use `confirmation_id`** bound to user + cart fingerprint + total + address (TTL ~300 s). Above ₹2,000 it returns `requires_extra_confirmation: true` **and no ID**; only a second call with `high_value_confirmation: true` issues one. A new preview invalidates previous ACTIVE confirmations. |
| 6 | `place_order` | destructive | `confirmation_id` | The **only** way to create an order. Inside one transaction it atomically claims the ID (`ACTIVE → USED`), reloads cart/address, recomputes totals, compares fingerprint/user/address, re-runs the safety engine on every line, re-checks the high-value flag, then creates the order and returns it (order number `TWG-XXXXXX`). Never works without a valid ID. |
| 7 | `track_order` | readOnly | `order_id?` (order id or `TWG-…` number; omit for latest active order, falling back to most recent) | Status, labelled timeline, remaining minutes, cancellable flag. Scoped to the caller's own orders. |
| 8 | `cancel_order` | destructive, idempotent | `order_id` (id or number), `reason?` | Cancels while `PLACED`, `ACCEPTED` or `PREPARING`. `OUT_FOR_DELIVERY` / `DELIVERED` / already `CANCELLED` → `ORDER_NOT_CANCELLABLE`. Scoped to the caller's own orders. |

There is no tool to edit the profile, addresses, budget defaults, or to place an order directly. Genie's only lever on the world is these 8 tools called with the end user's JWT.

---

## 6. The confirmation-ID protocol (why `place_order` can't be skipped)

Implemented in `packages/core/src/services/orderService.ts` and shared by REST (`POST /api/orders/preview` + `POST /api/orders`) and MCP (`preview_order` + `place_order`).

| Property | Implementation |
| --- | --- |
| Unpredictable | `randomBytes(32).toString('base64url')` — 256 bits, 43 URL-safe chars |
| Not stored in plaintext | Only `SHA-256(token)` (`OrderConfirmation.tokenHash`, unique) is persisted |
| Bound to context | Row stores `userId`, `restaurantId`, `addressId` + `addressHash`, `cartFingerprint` (SHA-256 of restaurant id + sorted `dishId:qty:unitPrice` lines + subtotal + total), `itemsCount`, `highValueAcknowledged` |
| Expiring | `expiresAt = now + CONFIRMATION_TTL_SECONDS` (default 300 s) |
| Single-use + concurrency-safe | `updateMany({ where: { id, status: 'ACTIVE' }, data: { status: 'USED', usedAt } })` inside the order transaction — of N concurrent duplicate submissions exactly one wins; the rest get `CONFIRMATION_USED` (409) |
| Invalidated | Any cart mutation (add / set / remove / clear) and every new preview invalidate outstanding ACTIVE confirmations |
| Re-validated before creation | Cart, address, totals, fingerprint, user, every dish's safety and the high-value flag are all re-checked before the order row is inserted |
| Foreign tokens | Another user's token is rejected with `CONFIRMATION_MISMATCH`, even with an identical cart |

Rejection codes returned by `place_order`: `CONFIRMATION_REQUIRED`, `CONFIRMATION_INVALID`, `CONFIRMATION_EXPIRED`, `CONFIRMATION_USED`, `CONFIRMATION_INVALIDATED`, `CONFIRMATION_MISMATCH`, `HIGH_VALUE_CONFIRMATION_REQUIRED` (plus the safety codes below if the cart became unsafe).

Unit coverage: `tests/unit/confirmation-token.test.ts` (9 tests: 1000 generated tokens unique, hash-at-rest, fingerprint changes on any dish/qty/price/total/user/address change, expiry, single-use, mismatch). Integration coverage: `tests/integration/orders.test.ts` (17 tests) and `tests/integration/mcp.test.ts` (6 tests).

---

## 7. Error codes you will see from tools

| Code | Typical cause |
| --- | --- |
| `VALIDATION_ERROR` | Zod rejected the tool arguments (wrong type, out of range, unknown enum) |
| `NOT_FOUND` | Unknown restaurant / dish / order, or an order that belongs to another user (no data leakage) |
| `UNAUTHORIZED` | Missing/invalid/expired JWT (HTTP 401 before any tool runs) |
| `RESTAURANT_CLOSED` | Restaurant is closed now, or closed between preview and place |
| `DISH_UNAVAILABLE` | Dish is unavailable |
| `DIET_CONFLICT` / `JAIN_CONFLICT` | Dish violates the user's diet (veg / eggetarian) or Jain requirement |
| `ALLERGEN_CONFLICT` | A listed allergen matches one of the user's allergies |
| `ALLERGEN_CROSS_CONTAMINATION` | User's allergen appears in the dish's cross-contamination list |
| `ALLERGEN_UNCERTAIN` | Allergen metadata missing / unparseable / unknown token — fail-closed for any user with allergies |
| `CART_RESTAURANT_CONFLICT` | Cart already holds items from another restaurant (`clear_cart=true` to replace) |
| `CART_EMPTY` | Preview / place with an empty cart |
| `QTY_LIMIT_EXCEEDED` | Line quantity above `MAX_QTY_PER_ITEM` (20) |
| `DELIVERY_UNAVAILABLE` | Delivery address farther than `MAX_DELIVERY_RADIUS_KM` (25 km) from the restaurant |
| `BUDGET_EXCEEDED` | Explicit hard budget would be exceeded by the full order total (never silently raised) |
| `HIGH_VALUE_CONFIRMATION_REQUIRED` | `place_order` attempted while the pending preview was flagged high-value but never acknowledged |
| `CONFIRMATION_*` | `place_order` without a valid, live, matching confirmation ID |
| `ORDER_NOT_CANCELLABLE` | Cancel attempted after `OUT_FOR_DELIVERY` / `DELIVERED` / `CANCELLED` |
| `INTERNAL_ERROR` | Unexpected server failure (details logged server-side only) |

Safety rules themselves are documented in [SECURITY.md](SECURITY.md) §4.

---

## 8. Canonical tool-call flow

```
search_restaurants(query, open_now=true)
  └─▶ get_menu(restaurant_id, safe_only=true)
        └─▶ add_to_cart(dish_id, quantity, budget?)
              └─▶ view_cart()                       ← itemized totals, ETA, warnings
                    └─▶ preview_order(budget?)      ← { confirmation_id?, requires_extra_confirmation? }
                          │
                          ├─ requires_extra_confirmation=true → show total → user explicitly approves again
                          │      └─▶ preview_order(high_value_confirmation=true) → { confirmation_id }
                          │
                          ├─ user says "no" / edits → cart unchanged, no place_order
                          │
                          └─ user explicitly approves → place_order(confirmation_id)
                                 └─▶ { order: { orderNumber: "TWG-…", status: "PLACED", … } }
                                       └─▶ track_order(order_id)  …  cancel_order(order_id)
```

The MCP server itself enforces the *state* part (preview/confirm/place). The *conversation* part — "only forward `place_order` when the user's current message is an explicit yes and the ID matches the pending preview" — is additionally enforced in `apps/genie/src/llmAgent.ts` (see [SECURITY.md](SECURITY.md) §6) so a misbehaving model cannot even reach the MCP server with a hallucinated order. Even if that gate were bypassed, the MCP backend still rejects any call without a valid confirmation ID.
