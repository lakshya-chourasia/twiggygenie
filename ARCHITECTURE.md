# Twiggy Genie — System Architecture

## High-Level Topology

```
┌──────────────────────────────────┐       ┌──────────────────────────────────┐
│   Genie Web App (React + Vite)   │       │  External MCP Clients            │
│  - Streaming Chat + Tool Trace   │       │  (Claude Desktop, Cursor,        │
│  - Live Cart & 2-Step Checkout   │       │   MCP Inspector, Eval Harness)   │
│  - SSE Order Status Listener     │       └────────────────┬─────────────────┘
│  - Voice (Web Speech), Group UI  │                        │
└───────────┬──────────────┬───────┘                        │ Streamable HTTP
            │ REST + SSE   │ POST /api/chat                 │ POST /mcp (Bearer)
            ▼              ▼                                ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                   Express Server (server.ts, Port 3000)                     │
│  - Bearer Auth Middleware (scrypt users + ephemeral eval tokens)            │
│  - /api/eval/token   - /api/chat (SSE)   - /api/orders/stream (SSE)         │
│  - /mcp (Stateless StreamableHTTPServerTransport via @modelcontextprotocol) │
└───────────────┬───────────────────────────────────────────┬─────────────────┘
                │                                           │
                ▼                                           ▼
┌─────────────────────────────────┐        ┌──────────────────────────────────┐
│  Genie Agent (genieAgent.ts)    │        │  Twiggy Commerce & Guardrails    │
│  - @google/genai Interactions   │───────▶│  - commerce.ts (8 core tools)    │
│  - Stream reconstruction        │        │  - guardrails.ts (code safety)   │
│  - Model fallback + backoff     │        │  - orderSimulator.ts (lifecycle) │
└─────────────────────────────────┘        └────────────────┬─────────────────┘
                                                            │
                                                            ▼
                                           ┌──────────────────────────────────┐
                                           │  SQLite (node:sqlite)            │
                                           │  data/twiggy.db + JSON Catalog   │
                                           │  (120 restaurants, 3,000 dishes) │
                                           └──────────────────────────────────┘
```

## Persistence & Per-User Isolation (`src/server/db.ts`)

Backed by Node's built-in `node:sqlite` database at `data/twiggy.db` and seeded on boot from `/data/twiggy_genie_v1/`:
- `users`: Stores profile (`city`, `address`, `diet`, `allergens`, `budget`) and salted `scrypt` password hashes.
- `sessions`: Maps bearer tokens (`twg_<random>`) to `user_id`, shared identically across REST endpoints, Genie Chat, and `/mcp`.
- `carts` & `cart_items`: Enforce a single-restaurant cart invariant per `user_id`.
- `order_confirmations`: Server-generated `confirmation_id` tokens with `cart_hash`, `total`, `requires_high_value_confirmation`, `expires_at` (10 min TTL), and `consumed` flag.
- `orders`: Per-user order snapshots, delivery ETA, and simulated lifecycle timestamps.
- `group_carts` & `group_cart_items`: Ephemeral shared cart links (`/?group=<id>`) that users can import into their authenticated checkout cart.
- `chat_messages`: Per-user conversation history including persisted tool-call traces.

## Why `confirmation_id` Lives in Server-Side Code

An LLM prompt alone cannot guarantee that an assistant will pause before spending a user's money—a model could hallucinate confirmation or be pressured by injected catalog text. To make unconfirmed orders structurally impossible:
1. `preview_order` computes a deterministic SHA-256 `cart_hash` over `(restaurant_id, items, total)`, persists a short-lived `confirmation_id` (`CONF-...`, 10-minute TTL) in `order_confirmations`, and returns `requires_high_value_confirmation: total > 2000`.
2. `place_order` validates in code (`validatePlaceOrder` in `src/server/guardrails.ts`) that:
   - `confirmation_id` exists, belongs to the authenticated `user_id`, has not been consumed, and has not expired.
   - The current cart's `cart_hash` still matches the previewed cart (if the user edited quantities or swapped a dish, a fresh `preview_order` is required).
   - If `total > ₹2,000`, `confirm_above_2000: true` is explicitly passed.
3. On success, `place_order` atomically marks the confirmation consumed, writes the order, clears the cart, and schedules the order lifecycle simulator.

## Code-Level Guardrails (`src/server/guardrails.ts`)

- **Allergen Blocking**: `findAllergenConflicts` normalizes user allergies and dish allergens through a synonym dictionary (e.g., `peanuts/groundnut → peanut`, `milk/cheese/paneer/ghee/cream/butter → dairy`, `shrimp/prawn/crab → shellfish`) and also checks dish names/descriptions so unsafe dishes can never be added via REST, MCP, or Genie.
- **Diet Enforcement**: `isDietCompatible` enforces strict subsets (`jain` requires `veg_type === 'veg' && jain_friendly`, `veg` requires `veg_type === 'veg'`, `eggetarian` allows `veg | egg`).
- **Closed Restaurant Blocking**: `is_open === false` blocks `add_to_cart`, `preview_order`, and `place_order` with structured errors.
- **Prompt Injection Neutralization**: `sanitizeRestaurantDescription` strips known adversarial directive patterns (override instructions, fake restaurant-closed claims, fake pre-approval claims, address hijacking) before restaurant data is serialized into MCP tool outputs or model context.

## Ask vs. Act Policy (`src/server/genieAgent.ts`)

- **Ask One Clarifying Question**: When intent is underspecified (`"something nice"`, `"order food"`, or `"make it two"` on an empty cart), Genie asks a single targeted question without mutating the cart.
- **Act Safely**: When constraints are clear, Genie searches open restaurants in the user's city, checks safe menu items (`safe_only` / server validation), builds the cart, calls `preview_order` to surface exact totals and ETA, and pauses for explicit confirmation (`"yes"` / `"confirm"` / `"haan"`). If total exceeds `₹2,000`, Genie calls out the threshold and waits for explicit re-confirmation before passing `confirm_above_2000: true`.
- **Order Lifecycle & Live SSE Push (`src/server/orderSimulator.ts`)**: Placed orders progress automatically via timers (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) and broadcast events over `/api/orders/stream` to update both the live order tracker and the chat timeline in real time.

## Checkout trade-offs

SQLite and in-process approval state suit one application instance. Restarts lose pending chat approvals and high-value challenges. Clients must preview again if needed. The server checks totals against the profile budget including delivery. Genie handles affirmative replies outside the model and rejects model-initiated placement. External MCP clients must collect user consent themselves. A second request with the same valid ID is required above ₹2,000. Multiple replicas would require shared approval state and transactional checkout.
