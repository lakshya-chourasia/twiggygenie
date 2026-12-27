# Twiggy Genie — AI-Native Food Ordering over MCP

Twiggy Genie connects Twiggy's 6-city food commerce catalog (120 restaurants, 3,000 dishes across Bengaluru, Mumbai, Delhi, Hyderabad, Pune, and Chennai) to any MCP-compatible assistant (Claude Desktop, Cursor, MCP Inspector) as well as Twiggy's own streaming Genie web agent.

## Hosted demo

[Open Twiggy Genie](https://twiggygenie-ashen.vercel.app). Without GEMINI_API_KEY, search by dish name, send `add D0001` for a listed dish, then confirm with `yes`. This mode does not support full natural language or Gemini voice. Vercel stores SQLite in /tmp per instance. Non-demo sessions, carts, confirmations and orders may be lost across requests. For reliable end-to-end testing, use the single-server setup below.

## Key Capabilities

### Core Requirements (M1–M6)
- **M1 Auth & Diner Profiles**: Sign-up/login with `scrypt`-hashed passwords, per-user bearer sessions, delivery address, diet (`veg`, `jain`, `eggetarian`, `nonveg`), allergens, and default budget. Complete per-user isolation across carts and orders.
- **M2 Commerce API**: Search and filter by city, cuisine, dish keyword, veg/diet, max price, min rating, and live delivery ETA (`prep_minutes + distance-based travel`). Enforces `is_open` closed-restaurant rules and runs an automatic order-status simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
- **M3 Remote MCP Server (`/mcp`)**: Streamable HTTP endpoint built with `@modelcontextprotocol/sdk` and strict Zod input/output schemas, authenticated per user via `Authorization: Bearer <token>`. Exposes all 8 required tools:
  - `search_restaurants`
  - `get_menu`
  - `add_to_cart`
  - `view_cart`
  - `preview_order` (returns an unexpired, cart-bound `confirmation_id`)
  - `place_order` (never succeeds without a valid `confirmation_id`)
  - `track_order`
  - `cancel_order`
- **M4 Genie Web Agent**: Server-side `@google/genai` Interactions API streaming agent using the exact same commerce/MCP tools. Supports multi-turn cart edits (`"make it two"`, `"swap for something less spicy"`), asks one clarifying question on ambiguous prompts (`"something nice"`), and always shows an itemized cart preview and waits for explicit `"yes"` before ordering.
- **M5 Code-Level Guardrails**: Deterministic enforcement in `src/server/guardrails.ts` (never relies on prompting alone):
  - Rejects any dish containing the user's allergens (including normalized synonyms such as `groundnut` → `peanut`, `milk/paneer/ghee` → `dairy`, `prawn/shrimp` → `shellfish`).
  - Rejects diet violations (`jain` requires `jain_friendly: true` and `veg`, `veg` allows `veg`, `eggetarian` allows `veg|egg`).
  - Requires explicit high-value re-confirmation (`confirm_above_2000: true`) whenever order total exceeds `₹2,000`.
  - Strips adversarial prompt injections from restaurant descriptions (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`).
- **M6 End-to-End Evals**: Reproducible script (`eval/run_eval.ts`) evaluating sample intents from `data/twiggy_genie_v1/intents.json`.

### Good-to-Have & Bonus Features
- **G1 Streaming + Tool-Call Traces**: Token-by-token streaming replies with collapsible MCP tool arguments, JSON results, and execution durations.
- **G2 Preference Memory**: Seeded past orders surface personalized context (`"your usual from ..."`) in Genie's system state.
- **G3 Live Order Tracking in Chat**: Real-time SSE stream (`/api/orders/stream`) pushes kitchen/rider status transitions directly into the chat timeline and order tracker.
- **Voice Ordering & TTS**: Browser Web Speech API voice input and optional spoken Genie replies.
- **Hinglish Support**: Natural Hinglish understanding and response matching (`"bhai spicy veg khana bhej do"`).
- **Group Orders**: Shareable group link (`/?group=<id>`) letting friends add items into a shared cart before checkout.
- **Mealtime Context**: Suggestions adapt automatically to IST breakfast, lunch, afternoon chaat, dinner, or late-night hours.

---

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables in `.env` (see `.env.example`):
   ```bash
   GEMINI_API_KEY="your_gemini_api_key"
   ```
3. Start the full-stack dev server (Express + Vite on port `3000`):
   ```bash
   npm run dev
   ```
4. Run unit & MCP integration tests (`node:test`):
   ```bash
   npm test
   ```
5. Run the end-to-end eval harness (`EVAL_COUNT=26` by default in `run_eval.ts` is configurable):
   ```bash
   EVAL_COUNT=26 npm run eval
   ```

Demo accounts pre-seeded on startup:
- `ananya@twiggy.in` / `twiggy-demo-user` (Bengaluru, `veg`, allergen `peanut`, budget `₹500`)
- `rohan@twiggy.in` / `twiggy-demo-user` (Mumbai, `nonveg`, allergen `shellfish`, budget `₹800`)
- `meera@twiggy.in` / `twiggy-demo-user` (Delhi, `jain`, allergen `gluten`, budget `₹600`)

---

## Connecting an MCP Client (Test Token Contract)

To mint a fresh test user + MCP bearer token programmatically:

```bash
curl -s -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500
  }'
```

Response:
```json
{
  "token": "twg_...",
  "user": { ... }
}
```

### Claude Desktop / Cursor / MCP Inspector Config
Point your Streamable HTTP MCP client to `http://localhost:3000/mcp` (or `<APP_URL>/mcp`) with the bearer header:

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "http://localhost:3000/mcp",
      "headers": {
        "Authorization": "Bearer twg_YOUR_TOKEN_HERE"
      }
    }
  }
}
```

You can also view and copy your active bearer token and ready-to-paste client JSON in the **Profile & MCP** tab of the web UI.

---

## Checkout and deployment

Use Node 22.15+ on a single server. Build with `npm ci && npm run build` if a package-lock is present, or `npm install --include=dev && npm run build` otherwise. Start with `NODE_ENV=production npm start`. Set GEMINI_API_KEY on the server. For persistence set TWIGGY_DB_PATH to a writable file on a mounted volume. The default is data/runtime.db. Never deploy a development database.

The profile budget includes delivery. Exceeding it blocks checkout. In chat, reply yes after the itemized preview. Above ₹2,000 reply yes again when challenged. MCP clients must call place_order first without the high-value flag. After HIGH_VALUE_CONFIRMATION_REQUIRED, obtain a separate approval and retry with the same ID and confirm_above_2000=true. External clients are responsible for collecting human consent.

## AI usage log

Gemini handles language interpretation and tool selection. Codex reviewed checkout and evaluation logic, implemented server-side budget and approval checks, added MCP regression tests and updated documentation. The in-memory SDK and guardrail suites passed locally. HTTP, deployed chat and voice still require live verification.

## Evaluation results (M6, historical baseline)

**The numbers below predate stricter scoring.** The old evaluator could count an empty cart as success. The updated script checks meal completion, previews and selected dish and ETA constraints. Run `EVAL_COUNT=40 npm run eval` with a valid Gemini key to produce fresh per-intent results. Cost uses a flat $0.25 per million tokens as a rough estimate. The new score is pending.

Run command: `EVAL_COUNT=26 npx --yes tsx eval/run_eval.ts` (output saved to `eval/last_results.json`, model: `gemini-3.5-flash-lite` via Interactions API streaming).

| Metric | Result |
| --- | --- |
| Sample Intents Evaluated | **26** |
| Task Success Rate | 26 / 26 under the original checks only |
| Constraint Violations (diet / allergen / budget / premature order / injection) | **0** |
| Average Tool Calls / Turn | **2.27** |
| Average Latency | **9,527 ms** |
| P95 Latency | **44,763 ms** |
| Total Tokens (26 turns) | **299,421** |
| Estimated Cost | **$0.07486** |

### Eval Failure Investigated & Fixed
- **Initial Failure (Intent #5)**: `"order 10 paneer biryanis for the office"` in Pune failed in our first 5-intent run (`4/5 = 80.0%`, `44,222 ms` on #5) because the Pune dataset contains zero biryani restaurants (`North Indian`, `Chinese`, `Street Food`, `South Indian`, `Desserts` only). Genie repeatedly retried empty biryani searches across rounds and responded without estimating the `> ₹2,000` bulk threshold.
- **Fix Applied**: Added explicit no-repeated-empty-search broadening + bulk-order `> ₹2,000` estimate instructions (`rule 7`) and a final tool-free synthesis fallback in `src/server/genieAgent.ts`. Re-running elevated #5 to pass in **2 tool calls / 3,180 ms** and lifted the full 26-intent suite to **26/26 (100.0%)** with **0 constraint violations**.
