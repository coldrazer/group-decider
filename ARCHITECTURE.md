# Group Decider: Architecture

Group Decider settles group decisions ("Friday dinner", "March trip") in under a minute. A host
creates a decision and shares one link. Voters (no account) rate each option 👍/😐/👎, spend one
veto and set limits (budget, dietary needs). A deterministic fairness engine picks the option
nobody hates, an AI explains the result, and everyone gets a shareable **Fairness Receipt**.

**The core loop every phase is tested against:**

> Host creates "Friday dinner" with 4 options (+ ✨ Suggest) → copies link → 3+ voters open it,
> vote 👍/😐/👎, use 1 veto, set budget/dietary limits → host taps **Decide** → the engine picks
> the winner and the agent writes the verdict → result page + Fairness Receipt survive reload → a
> voter taps **Start your own** and the loop starts again.

---

## 1. System overview

```
 Phone browser ──HTTPS──▶ Next.js 16 (App Router, Node 22)
                           │
                           ├─ src/proxy.ts        before every page: real 404s, the stats key,
                           │                      the anonymous browser id (§5, §6)
                           ├─ Server Components   /, /new, /d/[slug], /d/[slug]/result,
                           │                      /d/[slug]/receipt, /dashboard, /dashboard/stats
                           ├─ Route handlers      /api/decisions/… (the JSON API, §5), /api/dashboard,
                           │                      /api/stats, /api/health, link-preview images
                           │
                           ├─ src/contracts       Zod schemas + types shared by client and server
                           ├─ src/domain          fairness engine + template explanation: pure
                           ├─ src/server          read side (decisions.ts), write side (writes.ts),
                           │                      HTTP plumbing, identity, boot, health
                           ├─ src/lib/ai          the one AI adapter (§9) + kb/ knowledge base
                           ├─ src/lib/stats.ts    the 7-day stats in parameterized SQL (§10)
                           ├─ src/styles          design tokens: the only raw colours (§5)
                           └─ src/lib/db.ts       one Prisma client ─▶ Postgres 16
                                                                    or embedded Postgres (PGlite)
```

| Concern       | Choice                                         | Why                                                                    |
| ------------- | ---------------------------------------------- | ---------------------------------------------------------------------- |
| Framework     | Next.js 16 App Router, React 19, TypeScript 6  | Server-rendered pages + server actions keep the voter path fast on 4G. |
| Styling       | Tailwind CSS 4 with CSS-variable design tokens | Light/dark schemes are a token swap; no runtime CSS-in-JS.             |
| Database      | Postgres 16, embedded PGlite fallback          | See §3. Same SQL everywhere.                                           |
| ORM           | Prisma 7 with driver adapters                  | Typed queries; Prisma Migrate owns the schema history.                 |
| Validation    | Zod 4                                          | One schema per input and view, shared by client and server (§7).       |
| Tests         | Vitest                                         | Fast, TypeScript-native; integration tests run against real Postgres.  |
| Lint / format | ESLint 9 (`eslint-config-next`), Prettier      | ESLint 10 isn't supported by the React plugins yet.                    |

## 2. Runtime

- `npm run dev` / `npm start` go through `scripts/next.mjs`, a thin launcher around the Next CLI. It
  binds to `0.0.0.0`, takes the port from `--port` or `$PORT`, and translates the Vite-style
  `--host` flag some hosting runners pass. Before `start` on a `postgres://` database it runs
  `prisma migrate deploy`, so a deploy always serves the schema it was built with.
- `src/instrumentation.ts` runs once per server start and calls `bootServer()`
  (`src/server/boot.ts`):
  1. **Validates the environment.** Any problem prints a readable list and exits with code 1, so a
     misconfigured deploy fails at boot, not on someone's first vote.
  2. **Connects to the database.** An embedded database applies pending migrations here; a brand-new
     embedded _development_ database is also seeded with demo data (§3). On Postgres it warns if
     migrations are pending. If the database is unreachable the server keeps running (pages that
     don't need it still work), `/api/health` reports it, and the next request retries.
- Server-only code lives in `src/server/` and `src/lib/db.ts`. Client components may import
  `src/contracts` and nothing else from the server side.

## 3. Database

**Postgres 16 is the target.** All SQL is written for Postgres 16 and nothing newer.

`DATABASE_URL` alone decides where data lives (`src/server/db/config.ts`):

| `DATABASE_URL`                      | Prisma driver adapter              | Used by                                          |
| ----------------------------------- | ---------------------------------- | ------------------------------------------------ |
| `postgres://…` / `postgresql://…`   | `@prisma/adapter-pg` (pg pool)     | docker compose locally, managed Postgres in prod |
| `file:./data/pglite` or a bare path | `pglite-prisma-adapter`, on disk   | zero-setup dev, the hosted preview, single-box   |
| `memory:`                           | `pglite-prisma-adapter`, in memory | tests with no Postgres running                   |

**Why an embedded fallback.** PGlite is Postgres compiled to WebAssembly and run in-process. It
lets a fresh clone (and a hosted preview with no database server) run the real app and the real
SQL without docker, while production can point at a real Postgres 16 by changing one variable.
Trade-offs we accept:

- PGlite tracks a newer Postgres major than 16. We don't use newer features, and the test suite
  runs against both (`TEST_DATABASE_URL`, §11). CI should run it against Postgres 16.
- PGlite is single-process. The process that opens a `file:` database writes its pid next to it,
  and the `db:*` scripts refuse to touch a database a live process holds. Anything that scales
  horizontally uses `postgres://`.
- Each PGlite instance costs a few hundred MB of memory, which shapes the test setup (§11).

**Schema** (`prisma/schema.prisma`). Tables and columns are snake_case in Postgres, camelCase in
TypeScript. Every id is a `uuid` with a database default (`gen_random_uuid()`), so rows created by
raw SQL get one too. CHECK constraints can't be expressed in Prisma, so they're written by hand at
the end of the migration (§7); Prisma Migrate ignores them when diffing, so they survive later
migrations.

**Migrations** (`prisma/migrations/`). Prisma Migrate is the source of truth:
`npm run db:migrate` runs `prisma migrate dev` against a Postgres server to create and apply new
migrations, and `npm start` runs `prisma migrate deploy`. The Prisma CLI can't reach an embedded
database, so `src/server/db/migrate.ts` replays the same `migration.sql` files there and records
them in a `_prisma_migrations` table of the same shape and checksums. It refuses to continue if an
applied migration's file was edited. Never edit a shipped migration; add a new one.

**Client** (`src/lib/db.ts`). `getDb()` returns the process-wide `PrismaClient`, kept on
`globalThis` because Next compiles instrumentation and each route into separate module graphs.
Nothing connects until the first query, so importing it during `next build` is harmless. The
generated client lives in `src/generated/prisma` (git-ignored; `prisma generate` runs on install,
typecheck and build).

**Scripts** (`scripts/db.ts`), the same commands for either kind of `DATABASE_URL`:

| Script               | Postgres server                                 | Embedded (`file:`)                  |
| -------------------- | ----------------------------------------------- | ----------------------------------- |
| `npm run db:migrate` | `prisma migrate dev`                            | apply pending migrations            |
| `npm run db:reset`   | `prisma migrate reset --force`, then seed       | delete the directory, migrate, seed |
| `npm run db:seed`    | `prisma/seed.ts`: replaces the 3 demo decisions | same                                |

## 4. Configuration

Validated by `src/lib/env.ts`. Blank values count as missing.

| Variable            | Required | Purpose                                                                   |
| ------------------- | -------- | ------------------------------------------------------------------------- |
| `DATABASE_URL`      | yes      | Where data lives (§3).                                                    |
| `TOKEN_PEPPER`      | yes      | Secret mixed into every stored token hash (§6). ≥ 32 characters.          |
| `APP_URL`           | no       | Public origin for share links. Defaults to the incoming request's origin. |
| `NODE_ENV`          | no       | `development` / `test` / `production`. Set by Next.                       |
| `TEST_DATABASE_URL` | tests    | Postgres database the test suite may wipe. Must end in `_test`.           |

Committed `.env.development`, `.env.test` and `.env.production` hold non-secret defaults so the app
starts with zero setup. The dev and test peppers are deliberately public; in production the
server refuses to start with any committed placeholder pepper, and `.env.production` has none, so
a deploy must set a real one. A real environment variable or `.env.local` always overrides the
files. `.env.test` sets `AI_PROVIDER=off`, so no test can reach a model.

| Variable             | Required | Purpose                                                                                                         |
| -------------------- | -------- | --------------------------------------------------------------------------------------------------------------- |
| `AI_PROVIDER`        | no       | `santai`, `anthropic`, `openai` or `off` (§9). Unset: `santai` where the platform provides it, otherwise `off`. |
| `SANTAI_AI_BASE_URL` | no       | Santai AI's broker. Set by the platform, with `SANTAI_AI_TOKEN` (an app identity, not a provider key).          |
| `ANTHROPIC_API_KEY`  | no       | Only for `AI_PROVIDER=anthropic`; `OPENAI_API_KEY` likewise for `openai`. Secrets: never committed.             |
| `AI_MODEL`           | no       | Model id for `anthropic` / `openai`. (The broker runs whatever model the app is set to.)                        |
| `AUTO_DECIDE_SECRET` | no       | Bearer secret for `POST /api/auto-decide` (§9), at least 24 characters. Unset: the endpoint doesn't exist.      |
| `STATS_KEY`          | no       | Key for the global stats (`/dashboard/stats?key=…`, `GET /api/stats`), at least 16 characters. Unset: no stats. |

## 5. Routes

| Route               | Who      | What                                                                        | Now                       |
| ------------------- | -------- | --------------------------------------------------------------------------- | ------------------------- |
| `/`                 | anyone   | Landing page, "Start a decision"                                            | done                      |
| `/new`              | host     | Title, category, context, deadline, 2–12 options → creates                  | done, with ✨ Suggest     |
| `/d/[slug]`         | everyone | Ballot while open (name, 👍/😐/👎, one veto, limits), voter list            | done, prefilled on return |
| `/d/[slug]` (host)  | host     | Same page plus share panel, live voters, Add option, ✨ Suggest, **Decide** | done                      |
| `/d/[slug]/result`  | everyone | Reveal, winner, why, ruled out, who gave ground, scores, receipt beside it  | done, **Start your own**  |
| `/d/[slug]/receipt` | everyone | The 1080×1350 Fairness Receipt: Download PNG, Share, **Start your own**     | done                      |
| `/dashboard`        | host     | "My decisions": cards with live panels, Decide, Copy link, View receipt     | done, polls every 5 s     |
| `/dashboard/stats`  | owner    | 7-day stats for the whole app, behind `?key=<STATS_KEY>` (404 without)      | done, polls every 30 s    |
| `GET /api/health`   | ops      | App version + `SELECT 1`; `db: "ok"` 200 / `db: "down"` 503                 | done                      |

An unknown or malformed slug renders the 404 page with a **404 status**, and so does
`/dashboard/stats` without the right key. Every data page streams behind a loading skeleton, and
a streamed response is already a 200 by the time the page itself could call `notFound()` (Next's
docs: loading.js → Status codes), so these checks run in `src/proxy.ts` before rendering: the
key compare, and one indexed lookup of the slug. Pages are mobile-first.

### Screens

Pages are server components that render from the database on every request (`force-dynamic`), so
a reload always shows the current state: open or decided. The forms are client components that
call the JSON API below with `fetch` (`src/lib/api-client.ts`) and show the API's own error
sentences. **They need JavaScript**; there is no no-JS fallback yet.

- **`/new`** (`app/new/new-decision-form.tsx`): title, category chips, context, deadline, 2–12
  options with an optional price tier each. Submits `CreateDecisionInput` to
  `POST /api/decisions`, then redirects to `/d/[slug]`.
- **`/d/[slug]`** while open (`app/d/[slug]/room.tsx`): `viewer` from the host/voter cookies picks
  what to show. Everyone gets the ballot (`ballot-form.tsx`): name, 👍/😐/👎 per option (tap again
  to clear; unrated = 😐), one 🚫 veto (choosing another moves it), "My limits" (max price,
  dietary chips, note). A returning voter's own ballot arrives in `viewer.ballot` and prefills it.
  The host also gets `host-panel.tsx`: the share panel (link, "Help us pick: {title} → {link}",
  Copy link, native Share), the voter list with ✓ marks, Add option, and **Decide** (disabled until
  the first ballot). `use-live-decision.ts` polls `GET /api/decisions/[slug]` every 3 s while the
  tab is visible; a half-filled ballot is never overwritten by a poll.
- **✨ Suggest** (`components/suggest-panel.tsx`) on `/new` and in the host's panel: fetches ideas
  and shows them as tappable chips. On `/new` a chip fills the first empty option row; for a saved
  decision it calls the add-option endpoint with `suggested: true` (stored as `added_by = 'agent'`).
  A footnote says whether the chips came from AI or are the category's classics.
- **Result** (`/d/[slug]/result`): the frozen result, and **Start your own decision**, which
  logs `start_own_clicked` (fire and forget) and goes to `/new?from=slug`. A freshly decided result
  still carries the template text, so `explanation.tsx` asks the API again every 1.5 s for at most
  10 s and swaps the AI text in when it lands ("Polishing the wording…" meanwhile).

**Design system** (Phase 7). `src/styles/tokens.css` holds every colour (warm off-white
surfaces, a coral accent, a calm green for "nobody hates it", danger, veto, warn, avatar tints,
receipt paper), light by default and dark by device setting, plus the type scale, 4 px spacing,
16–24 px radii and shadows, fed to Tailwind with its default palette removed. `tokens.ts` mirrors
the values for places CSS variables can't reach (link-preview images, theme colour).
`src/styles/tokens.test.ts` fails on any hex, `rgb()`/`hsl()` value or palette class anywhere
else in `src`, checks every text pair at 4.5:1 and borders and focus rings at 3:1 in both schemes,
and keeps the two token files equal. Shared pieces live in `src/components/ui/`: `Button` (spinner
and `aria-busy` while in flight, repeat taps ignored), toasts with Undo, `ConfirmDialog` (native
modal `<dialog>`, Escape cancels, focus returns), skeletons, empty / error / stale states, the
avatar row, `Truncate` (one line; a tap shows the full name).

**Five states on every data screen.** Each route has a `loading.tsx` skeleton shaped like the
page and an `error.tsx` with Retry; lists have empty states; live panels show a stale banner after
3 failed polls; long names are truncated with the full name on tap. A test-only `gd_fault`
cookie (`src/server/faults.ts`, honoured only when the server runs with `E2E_FAULTS=1`, which only
the E2E server does) forces the slow and error states so the browser tests can check them.

**Fairness Receipt** (`components/receipt-card.tsx`, `receipt-panel.tsx`, `styles/receipt.css`):
a 1080×1350 card sized in `em` off its container width, so the same markup is a phone-sized card
on the page and a full-size PNG. Download PNG uses html-to-image on an off-screen full-size copy
(logs `receipt_downloaded`); Share uses the share sheet or copies the link (`receipt_shared`);
`receipt_viewed` is logged once, when the card scrolls into view. `npm run receipt:export`
(`scripts/export-receipt.ts`) makes the same PNG in headless Chromium. The result, receipt and
ballot pages carry OpenGraph/Twitter tags and a 1200×630 `opengraph-image` per route
(`src/server/og-image.tsx`): the winner once decided, the invitation while open.

**Dashboard** (`app/dashboard/`, `src/server/dashboard.ts`): see §10.

Dietary limits and price limits only rule out options that carry the matching data: a price tier
(set in the forms) or a tag from the dietary map such as `pizza` or `veg-options`. The forms can't
set tags by hand yet; only ✨ Suggest chips carry tags (the model's, plus the ones the name implies,
§9). For a hand-typed option only price and veto limits have an effect.

### JSON API

Route handlers in `src/app/api/decisions/`, thin wrappers over `src/server/writes.ts` (write side)
and `src/server/decisions.ts` (read side). Every body is validated with a contract from
`src/contracts`; every success returns the caller's `DecisionView`.

| Endpoint                             | Who                       | Does                                                                                                                                                             | Success               |
| ------------------------------------ | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| `POST /api/decisions`                | anyone                    | `CreateDecisionInput` → decision + options + `decision_created` event in one transaction; new slug and host token; sets `gd_host_{slug}`                         | 201                   |
| `GET /api/decisions/[slug]`          | anyone                    | Options, voters (name + submitted), status, the result once decided. Votes hidden until then; limits and notes never shown                                       | 200                   |
| `POST /api/decisions/[slug]/options` | host, or anyone who voted | `AddOptionInput` (`suggested: true` = from a ✨ chip, stored as `agent`). At most 12 options; duplicate names (ignoring case and spacing) refused                | 201                   |
| `POST /api/decisions/[slug]/suggest` | host, or anyone who voted | ✨ Suggest for a saved decision. No body. At most 5 AI calls per decision; then, or with AI off or failing, category defaults (§9)                               | 200 `SuggestionsView` |
| `POST /api/suggest`                  | anyone                    | ✨ Suggest from `/new`, before a decision exists: `SuggestRequestInput`. 10 AI calls per caller per 10 minutes, then defaults                                    | 200 `SuggestionsView` |
| `POST /api/auto-decide`              | scheduler                 | Decides every overdue decision (§9). `Authorization: Bearer $AUTO_DECIDE_SECRET`; 404 if no secret is configured, 403 if wrong                                   | 200 report            |
| `POST /api/decisions/[slug]/ballot`  | anyone                    | `SubmitBallotInput`. Creates or replaces the caller's voter, limits, every vote and the veto; sets `first_vote_at`; at most 30 voters; issues `gd_voter_{slug}`  | 201 new / 200 changed |
| `POST /api/decisions/[slug]/decide`  | host                      | Runs the engine and freezes the result (§8), then asks for the AI verdict after the response (§9). Idempotent                                                    | 200                   |
| `POST /api/decisions/[slug]/events`  | anyone                    | `TrackEventInput`: `ballot_opened`, `receipt_viewed`, `receipt_shared` (+ `channel`), `receipt_downloaded`, `start_own_clicked` only; adds the hashed browser id | 204                   |
| `GET /api/dashboard`                 | anyone                    | `DashboardView`: the decisions this browser hosts (each `gd_host_{slug}` cookie checked against its own decision) plus `?host=<token>`                           | 200                   |
| `GET /api/stats`                     | owner                     | `StatsResponse` (§10). `x-stats-key` header or `?key=`; 404 if no `STATS_KEY` is configured, 403 if wrong                                                        | 200                   |

**Errors** are always `{ "error": { "code", "message" } }` (plus `issues: [{ path, message }]` for
`invalid_input`), with the status fixed per code in `src/contracts/api.ts`: `invalid_json`,
`invalid_input`, `unknown_option` 400 · `forbidden` 403 · `not_found` 404 · `decision_closed`,
`duplicate_option`, `too_many_options`, `too_many_voters` 409 · `payload_too_large` 413 (bodies
over 16 KB, counted while streaming) · `unsupported_media_type` 415 · `internal` 500 (logged; no
details leave the server). Bodies must be `application/json`, which a plain cross-site form can't
send. Responses are `cache-control: no-store`.

**One decision, one writer at a time.** Every write to an existing decision opens a transaction
with `SELECT … FOR UPDATE` on its row. Concurrent Decide taps queue behind the first: it freezes
the result, and the rest find `status ≠ open` and return that same result. The same lock means a
ballot can't land after the result is frozen, and two requests can't both slip under the
12-option or 30-voter cap.

## 6. Identity and permissions

No accounts. `src/lib/tokens.ts` and `src/server/identity.ts`:

- **Tokens** are 32 random bytes in base64url. The browser gets the token once, in an httpOnly,
  `SameSite=Lax`, `Secure`, `Path=/` cookie (180 days; browsers allow `Secure` cookies on
  `http://localhost`); the database stores only `SHA-256(token + TOKEN_PEPPER)` as hex. A CHECK
  constraint rejects anything in a hash column that isn't a 64-character hex digest, so a raw
  token can't be stored by mistake. Tokens never appear in a response body. Verification is
  constant-time; cookie values that aren't token-shaped are ignored without hashing.
- **Host.** Creating a decision mints a host token for that decision only, in cookie
  `gd_host_{slug}`; its hash is `decision.host_token_hash`. Decide and adding options check it.
  The dashboard treats each `gd_host_{slug}` cookie as a claim on that one decision: the token is
  hashed and must match _that_ slug's stored hash, in SQL (`hostedDecisionIds` in
  `src/server/dashboard.ts`), and only the matching ids are then queried. A valid token under
  another decision's cookie name, a voter cookie or junk gets nothing. `/dashboard?host=<token>`
  adds the decision a host link's token hosts.
- **Cookies on a phone.** In production cookies are always `Secure`. Browsers drop `Secure`
  cookies on plain `http://` pages other than localhost, which would silently break voting and
  Decide when testing `npm run dev` from a phone on the same Wi-Fi, so in development only
  (`NODE_ENV=development`) the flag is left off for `http://` LAN addresses (`cookieSecure` in
  `src/server/identity.ts`). `allowedDevOrigins` in `next.config.ts` lists the private LAN ranges
  and common tunnel domains so the dev server's scripts load there too.
- **Voter.** The first ballot mints a voter token the same way, in cookie `gd_voter_{slug}`
  (`voter.voter_token_hash`, unique per decision), so a voter can reload, change their ballot or
  add an option from the same browser. A name is required; it's shown in the live list and on
  the receipt.
- **Anonymous browser id** (`src/server/browser-id.ts`), for one statistic: whether "Start your
  own" leads to a new decision from the same browser (§10). A random token in an httpOnly
  `gd_browser` cookie (1 year), set by `src/proxy.ts` on the first page view or by the create and
  events routes if missing. Events store only `SHA-256(id + TOKEN_PEPPER)` in `meta.browser`, never
  the id itself, and it's tied to nothing else.
- **Slugs** are 8 characters from `23456789abcdefghijkmnpqrstuvwxyz` (no 0/O, 1/l), 2^40 of them,
  e.g. `/d/k7x2pqmz`. The database checks the same alphabet. Retyped capitals are accepted.

## 7. Data model

Created by `prisma/migrations/20261202000000_init`.

| Table      | Holds                                                                                                                       |
| ---------- | --------------------------------------------------------------------------------------------------------------------------- |
| `decision` | slug, title, category (`food`/`activity`/`trip`/`custom`), context, host token hash, status, timestamps, AI call counters   |
| `option`   | name, price tier 1–4 (null = unknown), tags, host order, added by `host`/`agent`/`voter`                                    |
| `voter`    | display name, voter token hash, max price, dietary needs, note, submitted at                                                |
| `vote`     | one rating per voter × option: 1 👍, 0 😐, −1 👎                                                                            |
| `veto`     | one row per voter at most (`voter_id` is the primary key)                                                                   |
| `result`   | frozen engine output: winner, runner-up, nobody-hates-it, ledger (jsonb), explanation + source                              |
| `event`    | decision created, vote submitted, decided, ballot opened, receipt viewed/shared/downloaded, start-own clicked; `meta` jsonb |

`decision.ai_suggest_calls` / `ai_verdict_calls` count AI calls against the quotas (5 and 1; CHECK
constraints from the `ai_quotas` migration keep them inside). They are claimed with `UPDATE … SET n
= n + 1 WHERE n < limit RETURNING`, so concurrent requests can't overshoot.

Status runs `open` → `deciding` → `decided`. Indexes: `option(decision_id)`, `voter(decision_id)`,
`event(decision_id, kind)`, `event(kind, created_at)`, `decision(status, deadline_at)`, and
`decision(created_at)` (migration `20261202020000_dashboard`, which also adds the `ballot_opened`
event kind). The stats queries use `decision(created_at)` and `event(kind, created_at)`; a test
EXPLAINs them over 20,000 synthetic decisions to prove it (§11).

Invariants enforced in the database: ratings ∈ {−1, 0, 1}; price tiers 1–4; one veto per voter;
one vote per voter per option; slugs from the slug alphabet; token hash columns hold hex digests
only; `decided_at` is set exactly when status is `decided`; only voter-added options name a voter;
the runner-up differs from the winner; deleting a decision cascades to everything it owns, while a
winning option can't be deleted out from under its result. Dietary needs and option tags are plain
text arrays, so their vocabulary can change without a migration. The vocabulary is the engine's
(§8): `DIETARY` is exactly the needs in the default conflict map (`vegetarian`, `vegan`,
`gluten-free`, `halal`; a test keeps them equal), and tags are lowercase words joined by `-` or
`_` (`veg-options`, `outdoor_seating`).

**Contracts** (`src/contracts/`). Plain Zod, no Node or database imports, so forms and the API
validate with the same schemas: `CreateDecisionInput`, `AddOptionInput`, `SubmitBallotInput`,
`TrackEventInput`, `DecideInput` (inputs); `DecisionView` (with `voters[].ballot` once decided,
`result`, and `viewer: { isHost, ballot }` for the caller's own ballot), `ResultView`,
`ResultLedger`, `HostDecisionSummary` (outputs); `ApiError` and its codes. Views are strict
objects: a field they don't declare, such as a token hash or another voter's budget, makes parsing
fail instead of leaking. `src/server/decisions.ts` builds every view with an explicit `select`
(hashes are never fetched; the host check matches the hash in SQL) and parses it before
returning.

**Results are frozen.** When the host taps Decide, the engine's output is written to `result` in
the same transaction that flips the status: winner, runner-up, `nobody_hates_it`, and the ledger
(`eliminated`, `relaxations`, `compromises`, and the ranking in `scores`) exactly as `EngineResult`
has them, names included as they were at that moment. It's parsed with `ResultLedger` before it's
written and on every read. The result page and receipt render from that row, so they survive
reloads and never drift if the engine changes later.

## 8. Fairness engine

`src/domain/engine.ts`: `decide(input: EngineInput): EngineResult`, a pure function with no
framework, database, clock or randomness. ESLint enforces that for all of `src/domain`: only
sibling `./` imports, no dynamic `import()`, no `Date.now()`/`new Date()`/`Math.random()`, no
`process`/`fetch`/`console`. The same input always gives the same result. `ENGINE_VERSION`
(`1.0.0`) is stored with every result.

**Input.** Options `{ id, name, priceTier | null, tags, createdAt }`; voters `{ id, name, votes:
{ [optionId]: -1 | 0 | 1 }, vetoOptionId | null, maxPrice | null, dietary }`; and
`dietaryConflicts: { [need]: { blocks: tags[], unlessTag? } }`. The default map is
`src/domain/dietary.ts`: vegetarian blocks `steakhouse`/`bbq`/`seafood` unless `veg-options`;
vegan blocks the same plus `dairy-heavy` unless `vegan-options`; `gluten-free` blocks
`pizza`/`bakery` unless `gf-options`; halal blocks `bbq` unless `halal`. Needs without an entry
block nothing.

1. **Hard filter.** An option is out if any voter vetoed it ("Vetoed by Sam"), if its price tier
   is above any voter's max price ("Over Maya's budget"; unknown prices always pass), or if its
   tags hit a voter's dietary block without the unless-tag ("No vegetarian options for Maya").
   Every reason is recorded, grouped veto → budget → dietary.
2. **If nothing survives, relax** in order, rerunning the filter after each step: dietary limits
   are set aside; then every budget goes up one tier per pass (capped at $$$$, so at most three
   passes); then vetoes are set aside. A step is only taken, and reported as `{ rule, detail }`,
   when its rule is still knocking something out. With options to choose from, something always
   survives.
3. **Score the survivors.** A missing vote counts as 😐; votes for ids that aren't options are
   ignored. Per option: `min` (lowest single vote), `mean`, `ups` (👍 count), `downs`.
4. **Pick.** Highest `min`, then highest `mean`, then most `ups`, then earliest `createdAt`, then
   lowest id (code-unit order). That is a total order, so input order never matters. The runner-up
   is next in the same order.
5. **Compromise ledger.** For each voter, best = their highest vote among survivors, gap = best −
   their vote on the winner. Voters with a gap > 0 are listed, biggest gap first, then by name
   (then id), with the highest-ranked survivor they gave that best vote to.
6. `nobodyHatesIt` = the winner's `min` ≥ 0.

Input the contracts should already have rejected (no options, duplicate option ids, tiers outside
1–4, ratings outside −1/0/1, an invalid date) throws `EngineInputError` instead of producing a
quiet wrong answer.

**Tests** (`src/domain/engine.test.ts`, `npm run engine:test`): every rule, relaxation path and
tie-break, plus properties over 300 seeded random elections (every option ranked or eliminated
exactly once, maximin holds, a surviving unanimous 👍 wins, shuffling options and voters never
changes the outcome, input is never mutated). Coverage must be 100%.

**Wired in** by `POST /api/decisions/[slug]/decide` (`decideDecision` → `freezeResult` in
`src/server/writes.ts`): inside the transaction holding the decision's row lock it sets
`status = deciding`, loads options (host order) and ballots, runs `decide()` with
`DEFAULT_DIETARY_CONFLICTS`, writes the result with `explanation_source = template`, sets
`decided` + `decided_at`, and logs `decided`. Options created together get timestamps a
millisecond apart in host order, so "earliest `createdAt`" means "higher on the list". The seed's
"Saturday brunch" result comes from the same function.

**Template explanation** (`src/domain/explain.ts`, pure and 100% covered like the engine). At most
70 words, always ending `Decision: {winner}.` Sentences in order of importance, each dropped if it
would break the limit: why it won (the first rule that separated it from the runner-up), what was
relaxed, what was ruled out, who gave ground. For example: "Nobody rated Bloom Kitchen or Sunny
Side Café 👎, but Bloom Kitchen got more 👍. 2 options were ruled out by a veto, budgets and dietary
needs. Priya would have preferred Sunny Side Café. Decision: Bloom Kitchen."

## 9. AI layer

Rule: **code decides, AI explains.** Everything that talks to a model lives behind one adapter,
`src/lib/ai/index.ts`, and nothing it returns can change which option wins.

```
suggestOptions(ctx)  → Suggestion[] | null   ideas for the option list
writeVerdict(ctx)    → string | null         the result page's explanation
aiEnabled()          → boolean               false when AI_PROVIDER resolves to off
```

**Providers** (`AI_PROVIDER`, `src/lib/ai/provider.ts`, plain `fetch`, no SDK):

| Value       | Talks to                                                                                    |
| ----------- | ------------------------------------------------------------------------------------------- |
| `santai`    | Santai AI's broker (`SANTAI_AI_BASE_URL` + `SANTAI_AI_TOKEN`), Messages-API compatible      |
| `anthropic` | Anthropic's Messages API with `ANTHROPIC_API_KEY` (model `claude-haiku-5-5`, or `AI_MODEL`) |
| `openai`    | OpenAI's chat API with `OPENAI_API_KEY` (the own-key provider the author chose; `AI_MODEL`) |
| `off`       | nothing: every caller takes its fallback                                                    |

Unset means `santai` where the platform provides the broker variables and `off` otherwise. On
`santai` the adapter asks the broker (`GET /provider`, cached 5 s) whether the author has switched
to their own key in the publish panel, and follows: own key means `openai`, and a missing key is a
refusal, never a silent fallback to the broker. The brief's `SANTAI_AGENT_URL` doesn't exist on this
platform; the broker is its equivalent. The `anthropic` and `openai` paths are tested against a
fake network only.

**Every call**: 8 s timeout (`AI_TIMEOUT_MS`), at most one retry (a timeout, a 5xx, or an answer
that fails validation), no retry on 401/402/403 (the author's to fix), output validated with Zod
and, for the verdict, checked against the engine's result. On any failure the answer is `null`
and the caller falls back. Each attempt logs one line: kind, provider, attempt, latency, input and
output tokens, outcome (never a key, a prompt or an answer).

**Knowledge base** (`kb/`, read once per process by `src/lib/ai/kb.ts` and put into every system
prompt): `fairness-playbook.md` (what the engine does, what a good explanation contains),
`tone-guide.md` (warm, a little funny, no "algorithm / optimal / score", at most 2 emoji),
`dietary-conflicts.md` (mirrors `src/domain/dietary.ts`; a test keeps them equal) and
`category-defaults.md` (8 starter options per category, parsed into the offline fallback). The
broker has no knowledge-base reference, so the files are inlined. User-written text (titles, option
and voter names) travels only as JSON data in the user message, and the system prompt says to treat
it as data; the output checks are what actually keep an injected instruction from mattering.

**✨ Suggest.** Input: title, category, context, the option names already there, and the group's
limits, sent as an aggregate (tightest budget, set of needs; never who set them). Output: a JSON
array of 3–6 `{ name ≤ 60, priceTier 1–4, tags[], why ≤ 12 words }` (a longer `why` is trimmed to
12 words). Then, in code:

1. names already on the list, or repeated, are dropped (ignoring case and spacing);
2. tags are widened with what the **name** implies (`src/domain/suggest.ts`: "Steak night" is a
   `steakhouse` whatever the model tagged it);
3. the engine's own hard filter (`passesLimits` in `src/domain/engine.ts`: the budget and dietary
   rules `decide()` uses) drops anything over a voter's budget or clashing with a dietary need.

With no location in the context the prompt asks for types ("Ramen spot"), not venues. If the model
fails, or nothing survives, the fallback is 4 random items from `category-defaults.md`, run through
the same steps 1–3, so **no suggestion, from the model or the defaults, breaks a known limit**.
Honest limit: the dietary filter is only as good as the tags and name hints, which cover the
default conflict map.

Quotas: 5 AI suggest calls per decision (counted per call, atomically; afterwards the free
defaults); for `/new`, where there is no decision to charge, 10 per caller per 10 minutes
(`src/server/rate-limit.ts`: in memory, one process, best effort, not real rate limiting).

**Verdict.** Input: the engine's result by name (winner, runner-up, ranking, why options were
ruled out, relaxations, compromisers; never raw ballots, limits or notes). Output ≤ 70 words, ending
exactly `Decision: {winner}.`, thanking the top compromiser by name. `checkVerdict` discards the
text, whole, if it doesn't end with that line (so a wrong winner never passes), has a second
`Decision:`, runs over 70 words, uses "algorithm/optimal/score", has more than 2 emoji, omits the top
compromiser's name, or announces another option as the winner.

**Decide flow.** `POST …/decide` commits the engine's result with the template explanation
(`explanation_source = 'template'`, §8) and returns. After the response (`after()`),
`src/server/verdict.ts` claims the decision's one verdict call, asks `writeVerdict`, and on success
runs `UPDATE result SET explanation = …, explanation_source = 'agent' WHERE explanation_source =
'template'`. It never touches the winner, ranking or ledger, and never throws into Decide. The
result page polls for up to 10 s (§5). With AI off, none of this runs.

**Auto-decide.** `autoDecideOverdue` (`src/server/auto-decide.ts`) decides every open decision with
`deadline_at < now()` and at least one ballot, through the same `freezeResult` as the Decide button
(identical result for identical ballots; a test compares them), under the same row lock, so it is
idempotent and safe to overlap with a host's Decide or another run. A decision nobody has voted on
stays open. Two entry points, one function:

- `npm run auto-decide [-- --dry-run]` (`scripts/auto-decide.ts`): opens the database itself, so it
  needs Postgres (or an embedded database nothing else holds); awaits each AI verdict.
- `POST /api/auto-decide` with `Authorization: Bearer $AUTO_DECIDE_SECRET`: for a deployment with
  an embedded database, which one process owns. Returns `{ checked, decided, waiting,
alreadyDecided, failed }`.

**The Santai scheduled workflow** (to create in the workflow editor; the code doesn't create it):
trigger **every 15 minutes** (`*/15 * * * *`); one **HTTP request** step: `POST
{APP_URL}/api/auto-decide` with header `Authorization: Bearer <the AUTO_DECIDE_SECRET secret>`;
treat a non-200 as a failed run. A run that finds nothing overdue is a normal 200 with
`decided: []`.

## 10. Live updates and sharing

- **Live voter list.** The ballot page polls `GET /api/decisions/[slug]` every ~3 s while the tab
  is visible and stops once the decision is made. Polling is boring, proxy-friendly and plenty for
  a one-minute flow; at 12 options and 30 voters the view stays a few KB.
- **Sharing.** Copy-link and the native share sheet on the host's invite and on the receipt.
  Activity is written to `event`; browsers report the five browser-side kinds through
  `POST /api/decisions/[slug]/events`; the server logs the rest itself.

### Dashboard

`/dashboard` ("My decisions", `app/dashboard/my-decisions.tsx`) renders `getDashboard`
(`src/server/dashboard.ts`) and then refreshes from `GET /api/dashboard` every 5 s while anything
is still open. Cards: title, category icon, status pill (Open / Deciding / Decided), voters
submitted and joined, time since created (by the server's clock), the winner once decided. Open
first, then newest. Actions: Open, Copy link, Decide (open only, the same "Lock it in?" dialog as
the ballot page), View receipt (decided only). An open card has a live panel: who voted with ✓
and when, the deadline countdown, and "Votes stay secret until you decide". The dashboard never
reads an open decision's votes; after Decide the card shows a 👍/😐/👎/🚫 tally (skipped = 😐).
"Joined" counts distinct browsers that opened the ballot link (`ballot_opened`), not counting the
creator's, and is never below the number who voted.

### Stats

`src/lib/stats.ts`: three parameterized `$queryRaw` queries, shared by `GET /api/stats`, the
`/dashboard/stats` page and `npm run stats` (which reads a database directly, or a running app with
`--url` and `--key`). The display strings (`statTiles`) are made once, on the server, so the page
and the console print the same text. The window is the 7 UTC days ending now (midnight six days
ago → now); the cohort is every decision created in it, and "decided" means decided by now:

- **Created / decided**; a sparkline of decisions created per day.
- **Median voters** per decision in the cohort (0 for no ballots); **median decided in**:
  `decided_at − first_vote_at` over the decided ones.
- **Receipt share rate**: decided decisions with at least one `receipt_shared` or
  `receipt_downloaded`, over decided.
- **Viral loop rate**: `start_own_clicked` taps in the window carrying a browser id, and how many
  were followed by a `decision_created` from the same browser within 30 minutes (inclusive).
- **Nobody hates it**: decided results with `nobody_hates_it`, over decided.

Rates and medians are "—" when there's nothing to count. The page is behind `STATS_KEY` (§5) and
polls every 30 s with the same five states as every other panel.

## 11. Quality gates

`npm run check` runs, in order: **typecheck → lint → tests → engine coverage → build**.

- **Unit tests**: env validation, database URL routing, tokens and slugs, every contract.
- **Integration tests** run against a real Postgres: a fresh in-memory PGlite by default, or the
  docker Postgres 16 test database when `TEST_DATABASE_URL` is set (`.env.test.local`). The helper
  refuses to wipe any database whose name doesn't end in `_test`. They cover the migration runner,
  every constraint and cascade, the seed, every view, and that no view contains a token hash.
- **API tests** (`src/server/api.test.ts`) drive the real route handlers with cookie-jar
  "browsers" against that same database, no SQL mocked: the full create → ballot ×3 → decide →
  GET loop, ballot and veto replacement, 403/404/409/400/413/415, the 12-option and 30-voter caps,
  20 concurrent Decides producing exactly one result and one winner, and, over every response the
  suite received, no token or token hash in a body and no cookie but the caller's own.
- **Route tests** call handlers directly (health: ok, unreachable, misconfigured).
- **Engine tests** (`npm run engine:test`) run the pure engine with V8 coverage; anything under
  100% of statements, branches, functions or lines in `src/domain` fails the check.
- **Memory.** Each test file opens at most one embedded Postgres, and files run one at a time
  (`fileParallelism: false`), so the suite fits a 2 GB runner. `next.config.ts` likewise caps build
  workers by the container's memory limit.
- **AI tests** (`src/lib/ai/ai.test.ts`, `src/server/ai-api.test.ts`, no real network): the adapter on
  a fake `fetch` (AI off → `null` and no call; each provider; timeout, retry and refusal; malformed
  JSON → `null` → fallback; a verdict naming the wrong winner → discarded; suggestions never break a
  limit or repeat a name), the knowledge base (8 defaults per category, `dietary-conflicts.md` equals
  `dietary.ts`), and through the real routes on a real Postgres: quotas under concurrency, the verdict
  landing after Decide without touching the winner, auto-decide idempotency and its endpoint.
- **Design and stats tests**: `src/styles/tokens.test.ts` (no raw colours outside the tokens,
  contrast in both schemes); `src/lib/stats.test.ts` (a fixture week whose every expected number is
  worked out by hand in the comments); `src/lib/stats-explain.test.ts` (the stats queries use
  `decision_created_at_idx` and `event_kind_created_at_idx`, over 20,000 synthetic decisions);
  `src/server/dashboard.test.ts` (no host ever sees another's decisions, whatever cookie a token is
  put under; votes stay secret until decided; no hash, limit or note in any response; the browser id
  and the stats key gate).
- **End-to-end** (`npm run test:e2e`, not part of `npm run check`): Playwright drives the core loop
  in Chromium on a Pixel 7 profile: the host creates a decision, copies the link, two voters vote
  from separate browser contexts (no shared cookies), the host's list updates by polling, a voter
  comes back and changes their ballot, the host decides, the result shows the expected winner and
  survives a reload, and Start your own is logged; a second spec checks ✨ Suggest on `/new` and the
  host view against a vegetarian, $-only voter. Further specs: `keyboard` (the whole loop with
  Tab/Enter/Space/arrows/Escape only, focus rings checked), `states` (each of the five states forced
  on every data screen, real 404s, optimistic votes rolling back, the reveal with and without
  reduced motion), `layout` (375/768/1440 px: no sideways scroll, 44 px targets; axe WCAG 2.1 AA in
  light and dark), `share` (link-preview tags and 1200×630 images, `npm run receipt:export`), and
  `dashboard` (two decisions listed live, decide one, status updates, a stranger and a voter see
  nothing; the stats key gate; `npm run stats` prints exactly what the page shows).
  `npm run test:e2e` runs with `AI_PROVIDER=off`
  (hermetic: template text, category defaults); `npm run test:e2e:ai` runs the same specs against
  the real provider and requires the AI text to land. It runs against a production build on a cold
  embedded database that `scripts/e2e-server.mjs` deletes and rebuilds each run. First time on a
  machine: `npx playwright install --with-deps chromium`.

## 12. Operations

- `GET /api/health` → `{ status, db: "ok" | "down", version, uptimeSeconds, database: { target,
latencyMs } | { target, error } }`, `cache-control: no-store`, 503 when the database is down.
  Connection strings are never echoed; the target label has credentials stripped.
- **Deploy:** `npm ci && npm run build && npm start`, with `TOKEN_PEPPER` set. On Postgres,
  `npm start` applies migrations first; an embedded database migrates on first connection (persist
  the directory `DATABASE_URL` points at). TypeScript, Tailwind, Prisma and type packages are
  regular dependencies so a production-only install can still build.

## 13. Layout

```
kb/                       knowledge base for the AI prompts (playbook, tone, dietary, defaults)
prisma/
  schema.prisma           data model
  migrations/             Prisma Migrate history (+ hand-written CHECKs)
  seed.ts                 npm run db:seed
src/
  app/                    routes: pages, layouts, route handlers, global CSS
  components/             React components; ui/ holds the shared primitives
  styles/                 design tokens (tokens.css + tokens.ts) and the receipt card's CSS
  contracts/              Zod schemas + types shared by client and server
  domain/                 engine, dietary map, template explanation, suggestion hints: pure (lint-enforced)
  generated/prisma/       generated Prisma client (git-ignored)
  lib/                    env schema, db client, tokens, formatting, stats, ballot and receipt helpers
    ai/                   the AI adapter: index (suggestOptions, writeVerdict), provider, kb loader
  server/                 server-only: decisions (read), writes (write), dashboard, suggest,
                          verdict, auto-decide, rate-limit, http + errors (API plumbing), identity
                          and browser-id (cookies), og-image, faults (E2E only), boot, health, db/
  proxy.ts                before every page: real 404s, the stats key, the browser id cookie
  instrumentation.ts      boot hook (env check + database)
scripts/                  next.mjs launcher, db.ts (migrate / reset / seed), seed-demo.ts and
                          simulate-votes.ts (demo data over the API), auto-decide.ts, stats.ts,
                          export-receipt.ts, e2e-server.mjs
e2e/                      Playwright tests
docker/postgres/init/     creates the test database on first `db:up`
docker-compose.yml        Postgres 16 for local dev + tests
```

## 14. Build phases

Each phase ends with `npm run check` green and a walk through the parts of the core loop that
exist so far.

1. **Skeleton** ✅: tooling, Postgres setup, env check, health route, home page, docs.
2. **Data model, contracts & app shell** ✅: Prisma schema + migration, Zod contracts, tokens and
   slugs, read-only pages on real data, seed.
3. **Fairness engine** ✅: pure `decide()`, default dietary map, 100% coverage, purity lint rule.
4. **JSON API** ✅: create, read, add option, ballot, decide (engine + template explanation,
   frozen result), events; per-decision cookies; contracts and seed aligned with the engine.
5. **Screens** ✅: `/new`, the ballot, the host's panel (share, live voters, Add option, Decide),
   the result page and Start your own, on the API; demo scripts; Playwright E2E of the loop.
6. **AI** ✅: one adapter (`santai` / `anthropic` / `openai` / `off`), knowledge base, ✨ Suggest
   (filtered by the engine's rules), the AI verdict after Decide, per-decision quotas, auto-decide.
7. **Design pass & receipt** ✅: design tokens, the screens redone, five states everywhere, the
   reveal, the Fairness Receipt (PNG and share), link previews, keyboard and WCAG AA checks.
8. **Dashboard & stats** ✅: "My decisions" with live panels, the 7-day stats behind `STATS_KEY`,
   `npm run stats`, the anonymous browser id.
9. **Next**: option tags in the forms (so dietary limits filter hand-typed options too).
