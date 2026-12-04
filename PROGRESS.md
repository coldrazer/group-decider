# Progress

_Last updated: December 3, 2026 (US Pacific)_

| Phase                                | Status                                                            |
| ------------------------------------ | ----------------------------------------------------------------- |
| 1. Skeleton                          | ✅ done                                                           |
| 2. Data model, contracts & app shell | ✅ done                                                           |
| 3. Fairness engine                   | ✅ done                                                           |
| 4. JSON API                          | ✅ done                                                           |
| 5. Screens                           | ⚠️ built and tested; **one check needs you: the real-phone test** |
| 6. AI                                | ✅ done                                                           |
| 7. Design pass & Fairness Receipt    | ✅ done                                                           |
| 8. Dashboard & stats                 | ✅ done                                                           |
| 9. Option tags in the forms          | ✅ done (see below; `npm run check` not re-run this session)      |

Phase 5 is still not marked done: its first "Done when" (the loop on a real phone) needs a physical
phone. Nothing since depends on it.

## Phase 9: Option tags in the forms ✅ done

Hand-typed options can carry the dietary-map tags, on `/new` and on Add option. A name that
says nothing ("Bob's") is no longer invisible to a vegetarian's limit.

### Done when

| Check | Result |
| ----- | ------ |
| Tag picker on `/new` and Add option, for every tag the default dietary map uses | ✅ `TagPicker` (`src/components/tag-picker.tsx`); `src/lib/option-tags.test.ts` fails if the list drifts from `DEFAULT_DIETARY_CONFLICTS` |
| A vegetarian rules out a steakhouse whose name doesn't say so | ✅ `e2e/tags.spec.ts`: "Bob's" tagged Steakhouse and "Corner Grill" tagged BBQ, Pho untagged; Maya (vegetarian) likes all three; Pho wins and both others are "No vegetarian options for Maya" |
| Tags already implied by the name still apply | ✅ unchanged: `withInferredTags` still unions the picker's tags with the name hints on save |

### What was built

- **`TagPicker`** on the new-option draft and on each pill in `/new`, and on Add option in the
  host panel. Two groups: what it is (steakhouse, bbq, seafood, pizza, bakery, dairy-heavy) and
  what it caters for (veg-options, vegan-options, gf-options, halal). At most 8, the API's cap.
- Typed options send `tags`. A ✨ chip still starts from the chip's tags, and the host can change
  them before saving. `tagLabel` names the known tags ("Steakhouse", "Vegetarian options").
- The server already stored tags and unioned name hints (`writes.ts`); this phase is the forms.

### Not run here

The codebase lives on the hub. `npm run check` and `npm run test:e2e` were not re-run in this
session.

## Next action

1. **You:** `npm run check` and `npm run test:e2e` (the new file is `e2e/tags.spec.ts`). Add
   `STATS_KEY` and `AUTO_DECIDE_SECRET` plus the 15-minute workflow (ARCHITECTURE.md §9), and do
   the Phase 5 phone check.
2. **Still open:** no-JS fallback, option names that need a tag the picker doesn't list, rate
   limits, host access beyond one browser's cookies.


## Phase 8: Dashboard & stats ✅ done

### Done when

| Check                                        | Result                                                                                                                                                                                                                                                                                 |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard numbers equal hand-computed values | ✅ `src/lib/stats.test.ts`: a fixture week (7 decisions in the window plus traps: one before it, one after "now", one decided only after "now", 8 "Start your own" cases) with every expected number worked out by hand in the comments: 6 / 3, median 2 voters, 42 sec, 67%, 33%, 67% |
| `scripts/stats.ts` output matches the UI     | ✅ `e2e/dashboard.spec.ts` reads all six tiles on `/dashboard/stats` and finds the same value on the same line of `npm run stats -- --url … --key …`. Both use `statTiles()`; the unit test also checks the report line for each tile. Database mode run by hand (below)               |
| No cross-host leakage                        | ✅ `src/server/dashboard.test.ts`: another host's real token under my decision's cookie name, my token under my other decision's name, junk, unknown slugs, path tricks, a voter cookie: nothing leaks. No response has a hash, limit or note. E2E: a stranger and a voter see nothing |
| All checks exit 0                            | ✅ `npm run check` exit 0 (typecheck, lint, 288 tests, engine 73 at 100%, build); `npm run test:e2e` 21/21; `npm run test:e2e:ai` (loop + Suggest, live) 2/2                                                                                                                           |

### What was built

- **"My decisions"** (`/dashboard`, `src/app/dashboard/my-decisions.tsx`, `src/server/dashboard.ts`,
  `GET /api/dashboard`): every decision whose `gd_host_{slug}` cookie this browser holds. Each cookie
  is a claim on that one decision: its token is hashed and must match that slug's stored hash, in
  SQL; only the matching ids are then queried. Cards: title, category icon, status pill, "N voted ·
  M joined", time since created, the winner once decided; open first, then newest. Actions: Open,
  Copy link, Decide (same "Lock it in?" dialog), View receipt. Decided cards keep the receipt
  activity counts.
- **Live panel** per open decision: who voted with ✓ and how long ago, the deadline countdown, and
  "Votes stay secret until you decide". Polls every 5 s. After Decide, a 👍/😐/👎/🚫 tally; the
  dashboard never reads an open decision's votes.
- **Stats** (`src/lib/stats.ts`, three parameterized `$queryRaw` queries): created / decided, median
  voters, median decided-in, receipt share rate, viral loop rate, nobody-hates-it rate, and a 7-day
  sparkline; tabular numerals. `/dashboard/stats?key=<STATS_KEY>` (404 without the key) and
  `GET /api/stats` (403 wrong key, 404 when unset). Polls every 30 s.
- **`npm run stats`** (`scripts/stats.ts`): reads the database itself, or a running app with
  `--url` and `--key`; prints the same tiles.
- **Anonymous browser id**: an httpOnly `gd_browser` cookie (1 year), set by `src/proxy.ts` on the
  first page view or by the create/events routes. Events store only its peppered hash in
  `meta.browser`. Used for the viral-loop stat and for "joined".
- **Migration `20261202020000_dashboard`**: index `decision(created_at)` and the `ballot_opened`
  event kind (logged once per ballot page view by anyone but the host).
- **Five states** for both panels: skeletons, "No decisions yet — start one", error with Retry,
  stale banner after 3 failed polls, populated with truncation.

**Choices where the brief left room:**

- **"Joined"** didn't exist anywhere, so it's new: distinct browsers that opened the ballot link,
  not counting the creator's, never fewer than those who voted. It needs JavaScript, so link-preview
  bots don't count.
- **The 7-day window** is the 7 UTC calendar days ending now (it matches the sparkline's days). The
  cohort is decisions _created_ in it; "decided" means decided by now; the rates are over the
  cohort's decided decisions.
- **Viral loop rate** counts only taps that carry a browser id (none before today), in the window;
  "within 30 min" is inclusive, and the new decision must come after the tap.
- **The stats gate is a 404**, not a 403, so the page can't be told apart from one that doesn't
  exist. It's checked in `src/proxy.ts`, because the page streams behind a skeleton and a streamed
  response is already a 200 by the time the page could refuse.
- **"Open" on a decided card** goes to the result; on an open one, to the ballot.

### Index use (the PR notes: EXPLAIN)

From `src/lib/stats-explain.test.ts`, which builds 20,000 decisions and 60,000 events over 90 days,
ANALYZEs, then EXPLAINs exactly what `computeStats` runs (on the embedded Postgres; trimmed):

```
cohort:   Bitmap Heap Scan on decision d
            -> Bitmap Index Scan on decision_created_at_idx
                 Index Cond: created_at >= '2026-11-26 00:00+00' AND created_at <= '2026-12-02 18:00+00'
          SubPlan (shared/downloaded?) -> Index Scan using event_kind_created_at_idx on event e
                 Index Cond: kind = ANY ('{receipt_shared,receipt_downloaded}') AND created_at <= …
per day:  Index Only Scan using decision_created_at_idx on decision d
viral:    Bitmap Heap Scan on event click
            -> Bitmap Index Scan on event_kind_created_at_idx
                 Index Cond: kind = 'start_own_clicked' AND created_at between the window
          SubPlan (made a decision?) -> Bitmap Index Scan on event_kind_created_at_idx
                 Index Cond: kind = 'decision_created' AND created_at >= click.created_at
                             AND created_at <= click.created_at + '00:30:00'
```

The test fails if either index disappears from these plans, or a sequential scan of `decision` or
`event` appears. Two honest notes: the synthetic history has no shares, so for the share lookup a
real database may well prefer `event(decision_id, kind)` instead (also indexed); and this ran on
the embedded Postgres, not on a Postgres 16 server.

### Files changed

- **Added:** `prisma/migrations/20261202020000_dashboard`; `src/proxy.ts`;
  `src/server/{dashboard,browser-id,stats-key}.ts`, `dashboard.test.ts`, `db/lock.test.ts`;
  `src/lib/{stats,use-poll}.ts`, `stats.test.ts`, `stats-explain.test.ts`;
  `src/contracts/{dashboard,stats}.ts`; `src/app/api/{dashboard,stats}/route.ts`;
  `src/app/dashboard/my-decisions.tsx`, `src/app/dashboard/stats/{page,stats-panel,loading,error}.tsx`;
  `src/components/sparkline.tsx`; `scripts/stats.ts`; `e2e/dashboard.spec.ts`.
- **Edited:** `prisma/schema.prisma`; `src/server/writes.ts` (browser id on create and events);
  the create and events routes; `src/contracts/{api,index,contracts.test}.ts`; `src/app/d/[slug]/room.tsx`
  (`ballot_opened`); `src/lib/env.ts` (`STATS_KEY`), `.env.example`; `src/lib/format.ts` (+ test);
  `src/components/skeletons.tsx`; `src/app/dashboard/{page,loading}.tsx`; `src/server/api.test.ts`,
  `src/server/db/migrate.test.ts`; `src/server/db/lock.ts` (an exited-but-unreaped process no longer
  counts as holding the embedded database); `package.json` (`stats`); `playwright.config.ts`
  (a test-only `STATS_KEY`); `e2e/{states,layout,loop}.spec.ts`; `src/app/page.tsx`;
  `ARCHITECTURE.md` (§1, §4, §5, §6, §7, §10, §11, §13, §14), `README.md`.
- **Restored:** `.env.development`, `.env.test`, `.env.production`, `.env.test.example`: the
  workspace restart left them missing (second time; see open issues). Restored byte for byte.

### Commands run and results

| Command                                                             | Result                                                                                             |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `vitest` on `stats.test`, `stats-explain.test`, `dashboard.test`    | ✅ 4 + 2 + 8 passed, first run                                                                     |
| `npm run check` (three times; the last after the final code change) | ✅ exit 0: 25 files / 288 tests, engine 73/73 at 100%, build                                       |
| `npm run test:e2e`                                                  | ❌ first run (9 failures: memory thrash, 2 locator slips, 2 real bugs) → fixed → ✅ 21/21, 4.0 min |
| `npm run test:e2e:ai -- e2e/loop.spec.ts e2e/suggest.spec.ts`       | ✅ 2/2 against the live provider; the AI text still lands on the redesigned result page            |
| `DATABASE_URL=file:./data/e2e npm run stats`                        | ✅ "2 / 1 · 1.5 · 11 sec · 100% · 0% · 100%", which matches what that run did by hand              |
| `npm run stats -- --url … --key wrong` / `-- --bogus`               | ✅ one-line errors, exit 1                                                                         |
| `curl` on the preview: `/d/zzzzzzzz`, `/dashboard/stats` (no key)   | ✅ 404; real decisions (also in capitals) 200                                                      |
| `npm run format:check`                                              | ✅                                                                                                 |

### Open issues

1. **Set `STATS_KEY`** (16+ characters) as a secret to turn on `/dashboard/stats`; until then it's
   a 404. `AUTO_DECIDE_SECRET` and the 15-minute workflow are also still unset (Phase 6).
2. **The committed `.env.*` files vanished again** when the workspace restarted, which crashed the
   preview ("TOKEN_PEPPER is missing") until I restored them. If they keep disappearing, the fix is
   to move the public dev/test defaults into code so the app doesn't depend on those files.
3. **Stats count everything**, including demo, seed and test decisions in the same database.
4. **Events can be inflated**: `POST …/events` has no rate limit, so someone could skew the share
   and viral-loop rates. Same as the earlier "no rate limiting" issue.
5. **EXPLAIN ran on the embedded Postgres**, not Postgres 16; run the explain test with
   `TEST_DATABASE_URL` in CI.
6. **This 2 GB machine** can't build or run the browser tests with the preview's dev server running
   (the build alone peaks near 1.8 GB): the preview was paused during those runs and came back
   on its own.
7. Still open from before: the Phase 5 phone check, option tags in the forms, no-JS fallback,
   `npm audit` (3 high, Prisma CLI), host access living in one browser's cookies.

## Next action

Done in Phase 9 (December 3): option tags on `/new` and Add option. Still yours: `STATS_KEY`,
`AUTO_DECIDE_SECRET` and the 15-minute workflow, and the Phase 5 phone check.

---

## Phase 7: Design pass & Fairness Receipt ✅ done

Built in the previous session, verified in this one after the workspace restart.

### Done when

| Check                                                    | Result                                                                                                                                                                                                                                                                                          |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| All five states verified by forcing each                 | ✅ `e2e/states.spec.ts`: loading and error (with Retry) forced on all six data screens with the test-only `gd_fault` cookie; empty on every screen; stale forced by failing polls on the ballot and dashboard; populated with a 60-character name truncated and expanded by tap; plus real 404s |
| No hardcoded colors in components                        | ✅ `src/styles/tokens.test.ts` (in `npm run check`): no hex, `rgb()`/`hsl()` or palette class outside `src/styles/tokens.*`; Tailwind's default palette is removed; contrast checked in both schemes                                                                                            |
| The whole loop is completable by keyboard alone          | ✅ `e2e/keyboard.spec.ts`: create → vote → Decide (dialog, Escape, focus return) → Download PNG → Start your own with Tab/Enter/Space/arrows/Escape only, focus rings checked                                                                                                                   |
| The receipt PNG exports cleanly; pasted links show an OG | ✅ `e2e/share.spec.ts`: `npm run receipt:export` → 1080×1350 PNG (and refuses an undecided or unknown slug); result, receipt and ballot links carry `og:*` tags and a 1200×630 PNG preview. Download PNG in `e2e/loop.spec.ts` gives 1080×1350 too                                              |
| All checks exit 0                                        | ✅ `npm run check` exit 0; `npm run test:e2e` 21/21 (incl. 375/768/1440 px, 44 px targets, axe WCAG 2.1 AA light and dark); live AI loop 2/2                                                                                                                                                    |

### What was built

- **Tokens** (`src/styles/tokens.css`, mirrored in `tokens.ts` with a parity test): semantic colours
  (canvas, surface, ink, muted, accent coral, success green, danger, veto, warn, avatar tints, receipt
  paper), light by default and dark by device setting; 4px spacing base, type scale, radii 16/20/24px,
  shadows, motion easings. Every text pair is tested at ≥ 4.5:1 and control borders/focus rings at
  ≥ 3:1, in both schemes.
- **Shared UI** (`src/components/ui/`): `Button` (spinner + `aria-busy` while in flight, repeat taps
  ignored), toasts with Undo, `ConfirmDialog` (native modal dialog; Escape cancels; focus returns),
  skeletons, empty/error/stale states, avatar row, `Truncate` (one line, full name on tap).
- **/new**: one column, rotating title placeholder (Friday dinner → Movie night → March trip), category
  chips, options as removable pills (Undo toast), Enter adds, ✨ Suggest chips pop in one by one.
- **Ballot**: one card per option, 56px 👍 😐 👎, a 🚫 veto toggle that tints the card red, sticky
  bar with "3/4 rated" and Submit, collapsible "My limits" (price pills, dietary chips). Once a ballot
  is in, card taps save at once (optimistic) and roll back with a notice if the save fails.
- **Waiting**: avatar initials with a ✓ that pops in as polling finds each voter; a stale banner after
  3 failed polls.
- **Host**: share card, live voters, Decide behind "Lock it in? Voting closes for everyone."
- **Result**: a 1.2 s CSS reel through the options, then the winner lands with confetti (none with
  reduced motion), "Nobody hates it 💚", ruled-out list with 🚫/💸/🥗, who gave ground (MVP), scores.
- **Fairness Receipt** (`/d/[slug]/receipt` and beside the result): a 1080×1350 card that scales
  to any width, receipt paper, monospace accents, everything the brief lists. Download PNG
  (html-to-image, `receipt_downloaded`), Share (share sheet, else copy; `receipt_shared`),
  `receipt_viewed` once it scrolls into view.
- **Link previews**: OpenGraph/Twitter tags on the ballot, result and receipt routes, and a 1200×630
  `opengraph-image` per route (the winner once decided, the invitation while open).
- **Five states**: `loading.tsx` skeletons and `error.tsx` with Retry for /new, ballot, result,
  receipt, dashboard; empty states; stale banner; truncation.
- **Landing page**: the three generic step cards now show real UI previews.
- **`scripts/export-receipt.ts`** (`npm run receipt:export -- --slug <slug> [--url] [--out]`).
- **Fixed on the way**: "My limits" used to snap shut when you cleared your limits while it was open.
- **Fixed while verifying (this session)**: unknown decision links had become "soft" 404s (a 200
  with a noindex tag) once the pages streamed behind skeletons; `src/proxy.ts` now answers them
  with a real 404 before rendering. The home page's "How it's fair" list was an invalid definition
  list (axe); it's an ordered list now. The vetoed card's tint is deeper in dark mode.

### Files changed

- **Added:** `src/styles/{tokens.css,tokens.ts,tokens.test.ts,receipt.css}`;
  `src/components/ui/{button,toast,confirm-dialog,states,truncate,avatars}.tsx`;
  `src/components/{receipt-card,receipt-panel,reveal,confetti,skeletons,route-error}.tsx`;
  `src/lib/{ballot,receipt}.ts` (+ tests), `src/lib/format.test.ts`;
  `src/server/{faults,origin}.ts`, `src/server/og-image.tsx`; `src/app/d/[slug]/share-meta.ts`;
  `opengraph-image.tsx` for the ballot, result and receipt; `loading.tsx` + `error.tsx` for `/new`,
  ballot, result, receipt, dashboard; `scripts/export-receipt.ts`, `scripts/lib/png.ts`;
  `e2e/{keyboard,states,layout,share}.spec.ts`, `e2e/seed.ts`.
- **Edited:** `src/app/globals.css`, `layout.tsx`, `page.tsx`, `not-found.tsx`; every screen under
  `src/app/new` and `src/app/d/[slug]`; `src/components/{site-header,page-shell,logo,example-receipt,
price-select,suggest-panel,start-own-button}.tsx`; `src/lib/{api-client,format}.ts`;
  `e2e/{helpers,loop,suggest}.spec.ts`; `scripts/e2e-server.mjs` (`E2E_FAULTS`); `package.json`
  (html-to-image, `@fontsource/bricolage-grotesque`, `@axe-core/playwright`, `receipt:export`).

### Commands run and results

See Phase 8's table: the same runs verified both phases. Earlier, before the restart:
`npm run receipt:export` against the preview gave a clean 1080×1350 PNG, and screenshots at 375
(light), 768 (dark) and 1440 (light) were reviewed and fixed.

### Open issues

Folded into Phase 8's list above.

---

## Phase 6: AI ✅ done

Rule kept: **code decides, AI explains.** The winner, ranking and ledger are written by the engine
before any model is asked, and nothing the AI returns is ever written to them.

### Done when

| Check                                                  | Result                                                                                                                                                                                                                                     |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Loop passes with `AI_PROVIDER=off` and a real provider | ✅ `npm run test:e2e` (AI off): 2 passed. `npm run test:e2e:ai` (Santai AI's broker, live): 2 passed, and the AI text landed on the result page without a reload                                                                           |
| No suggestion ever breaks a voter's limits             | ✅ Model suggestions and the offline defaults go through the engine's own budget/dietary filter (plus tags implied by the name). Tests: 50 random seeds × 4 categories, a mis-tagged "Steak night", API and E2E (vegetarian, $-only voter) |
| `auto-decide` decides overdue decisions idempotently   | ✅ Second run decides nothing; 5 overlapping runs give exactly one result and one `decided` event; same result as the Decide button; run for real against an embedded database (decided 1, left the no-ballot one waiting, 2nd run no-op)  |
| All checks exit 0                                      | ✅ `npm run check` exit 0 (typecheck, lint, 250/250 tests, engine 100%, build). Whole suite also 250/250 on PostgreSQL 16.16. Prisma reports no drift                                                                                      |

### What was built

- **Adapter** `src/lib/ai/index.ts`: `suggestOptions`, `writeVerdict`, `aiEnabled`. 8 s timeout, one
  retry, Zod validation, `null` on any failure; one log line per attempt (provider, latency, tokens).
  Providers in `provider.ts`: `santai`, `anthropic`, `openai`, `off` via `AI_PROVIDER`.
- **Knowledge base** `kb/` (four files), inlined into the system prompt; `dietary-conflicts.md` is
  tested equal to `src/domain/dietary.ts`; 8 defaults per category, tested.
- **✨ Suggest**: `POST /api/decisions/[slug]/suggest` (host or voter), `POST /api/suggest` for `/new`,
  chips on `/new` and the host view; tapped chips are stored as `added_by = 'agent'`.
- **Verdict**: after Decide commits with the template, `after()` asks `writeVerdict` and
  `UPDATE`s the result only if it passes `checkVerdict` (ends exactly `Decision: {winner}.`, ≤70 words,
  names the top compromiser, no "algorithm/optimal/score", ≤2 emoji, no other winner). The result page
  polls up to 10 s.
- **Quotas**: 5 suggest calls and 1 verdict call per decision, claimed atomically in SQL and enforced
  by CHECK constraints (migration `20261202010000_ai_quotas`).
- **Auto-decide**: `npm run auto-decide [-- --dry-run]`, `POST /api/auto-decide` behind
  `AUTO_DECIDE_SECRET`, and the 15-minute scheduled workflow written up in ARCHITECTURE.md §9.

**Choices where the brief left room, or where I differed:**

- **`SANTAI_AGENT_URL` doesn't exist here.** Santai AI is reached through the platform's broker
  (`SANTAI_AI_BASE_URL` + `SANTAI_AI_TOKEN`), which `AI_PROVIDER=santai` uses. I also added an
  `openai` provider, because you picked OpenAI as the own-key provider.
- **Who pays: Santai AI** (your answer), recorded. The adapter follows the publish panel's switch to
  your own key (OpenAI) with no redeploy. The `anthropic` and `openai` paths are tested only against a
  fake network; only `santai` ran live.
- **Santai KB reference isn't available for the broker**, so the `kb/` files are inlined.
- **Suggestions on `/new` have no decision to charge**, so they're capped at 10 per caller per 10
  minutes (in memory, one process) before falling back to the free defaults.
- **A decision nobody voted on is not auto-decided**; it stays open for the host.
- **`test:e2e` runs with AI off** (hermetic); `test:e2e:ai` is the live run. Neither is in `npm run check`.
- Tests set `AI_PROVIDER=off` in `.env.test`, so no test can reach a model.

### Files changed

- **Added:** `kb/*.md` (4); `src/lib/ai/{index,provider,kb,ai.test}.ts`; `src/domain/suggest.ts` (+test);
  `src/contracts/suggest.ts`; `src/server/{suggest,verdict,auto-decide,rate-limit,ai-api.test}.ts`;
  routes `src/app/api/suggest`, `src/app/api/decisions/[slug]/suggest`, `src/app/api/auto-decide`;
  `src/components/suggest-panel.tsx`; `src/app/d/[slug]/result/explanation.tsx`;
  `scripts/auto-decide.ts`; `e2e/{helpers,suggest.spec}.ts`;
  `prisma/migrations/20261202010000_ai_quotas`.
- **Edited:** `src/domain/engine.ts` (`passesLimits`, the engine's filter exposed; engine behaviour
  unchanged), `src/server/writes.ts` (`autoDecideDecision`, `findOverdueSlugs`, agent-added options,
  decide returns the id), the decide route, `src/lib/env.ts`, `src/lib/api-client.ts`, `/new` form,
  host panel, result page, contracts, `prisma/schema.prisma`, `package.json`, `.env.test`,
  `.env.example`, `scripts/e2e-server.mjs`, `e2e/loop.spec.ts`, `src/server/db/migrate.test.ts`,
  `ARCHITECTURE.md` (§4, §5, §7, §9, §11, §13, §14), `README.md`.

### Commands run and results

| Command                                                 | Result                                                                                     |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `npm run check`                                         | ✅ exit 0: 250/250 tests (17 files), engine 73/73 at 100%, build                           |
| Full suite on PostgreSQL 16.16 (`TEST_DATABASE_URL`)    | ✅ 250/250                                                                                 |
| `prisma migrate status` / `migrate diff` on that server | ✅ up to date, no difference                                                               |
| `npm run test:e2e`                                      | ✅ 2 passed (AI off)                                                                       |
| `npm run test:e2e:ai`                                   | ✅ 2 passed (live Santai AI; run twice)                                                    |
| `npm run auto-decide` on a scratch embedded DB, twice   | ✅ decided 1, 1 left waiting; second run decided 0                                         |
| Live probe of the adapter                               | ✅ types not venues with no location, limits respected, verdict thanks the top compromiser |

### Open issues

1. **The Phase 5 real-phone check is still yours.**
2. **The scheduled workflow isn't created.** It must be added in the workflow editor, with an
   `AUTO_DECIDE_SECRET` secret on the app (not set yet; the endpoint is off until it is). Steps are
   in ARCHITECTURE.md §9. For a deploy: `TOKEN_PEPPER` is set; `AUTO_DECIDE_SECRET` is not.
3. **Hand-typed options still have no tags**, so dietary limits only filter ✨ chips and seed data.
   The tag picker for forms is still to do (Phase 7).
4. **Own-key providers (`anthropic`, `openai`) are untested against the real APIs.**
5. **Rate limiting** is only the in-memory guard on `/api/suggest`; still none elsewhere.
6. **The dietary filter is only as good as tags and name hints**, which cover the default conflict map.
7. **AI verdict arrives after the response**; on a host that stops the process right after responding,
   the template stays (safe, by design).
8. Open issues 3–16 from Phase 5 below still apply (JS needed, deadline only a label until the
   scheduler runs, no `docker compose` or true `npm ci` run here, `npm audit` 3 high via Prisma, …).
9. On this 2 GB machine, tests and builds get killed while the preview server runs; stop it first.

## Next action: Phase 7, Share loop & design

1. Add `AUTO_DECIDE_SECRET` (a secret) and create the 15-minute workflow (ARCHITECTURE.md §9).
2. Tag picker in the forms (test first, plus an E2E step: a vegetarian voter rules out a steakhouse).
3. Receipt sharing/download, `receipt_viewed`, dashboard polish, the design pass.
4. Still outstanding from Phase 5: the real-phone check.

---

## Phase 5: Screens

### Done when

| Check                                                 | Result                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The loop works on a real phone over LAN (or a tunnel) | ⚠️ **Not verified on a physical phone.** Verified in Chromium with a Pixel 7 profile (touch, phone viewport), and in a real browser through a non-loopback `http://` address (`172.18.0.86:4100`) on the dev server, which is what a phone on Wi-Fi does: hydration, cookies without `Secure`, create → vote → prefill on reload → Decide → result all worked |
| The E2E test passes from a cold DB                    | ✅ `npm run test:e2e`: 1 test, passes in about 40 s. Run 4 times, including twice in a clean copy with no `.next` and no `data`; every run deletes `data/e2e` and builds first, so migrations apply from nothing                                                                                                                                              |
| `seed-demo` produces the "Pho beats Sushi" result     | ✅ `npm run demo:seed -- --url … --decide` against the running preview printed "Decided: Pho Saigon beats Sushi Zen." A unit test runs the same data through the engine (Pho wins; Prime Steakhouse ruled out by Alex's veto, Jordan's budget and Sam's vegetarian need; Alex and Riley gave ground)                                                          |
| All checks exit 0                                     | ✅ `npm run check` exit 0 in a clean copy: typecheck → lint → 156/156 tests (14 files) → engine:test 60/60 at 100% → build. `format:check` passes                                                                                                                                                                                                             |

### Your one check: the loop on a phone

1. Run `npm run dev` on your computer. On the same Wi-Fi, open `http://<your computer's IP>:3000/new`
   on the phone (dev only skips `Secure` cookies on plain-http LAN addresses). Or open the hosted
   preview's address on the phone, which is HTTPS.
2. Create a decision, tap **Copy link**, then vote from a second browser or device.
3. Back on the phone, watch the voter list tick, tap **Decide**, check the result.

If anything misbehaves, tell me what you saw and on which phone and browser.

### What was built

- **`/new`**: title, category chips (food/activity/trip/custom), context, deadline, 2–12 options
  with add/remove. Submits to `POST /api/decisions` and redirects to `/d/[slug]`. Errors from the
  API (duplicate name, bad input) show in the form.
- **`/d/[slug]` for a voter**: name, a row per option with 👍 😐 👎 (tap again to clear; unrated
  counts as 😐), a 🚫 veto (choosing another moves it), "My limits" (price $–$$$$, dietary chips
  vegetarian / vegan / gluten-free / halal / none, a note). Submit → "You're in ✓". Returning
  from the same browser prefills the whole ballot from the voter cookie, and the button becomes
  "Update my ballot".
- **`/d/[slug]` for the host**: the same page plus a share panel (the link, "Help us pick:
  {title} → {link}", **Copy link**, and the phone's native **Share…** when there is one), the voter
  list with ✓ marks that polls every 3 s, **Add option**, and **Decide** (disabled with 0 ballots).
- **Decide → `/d/[slug]/result`**: winner, explanation, runner-up, scores, "Knocked out" with
  reasons, "Who gave ground", and **Start your own decision**, which logs `start_own_clicked` and
  goes to `/new?from=slug`.
- **Every page renders from the database on each load**, so reloads show the true state. A decided
  decision's ballot page says "This one's decided" and links to the result.
- **`scripts/seed-demo.ts`** (`npm run demo:seed`): creates "Friday dinner" (Sushi Zen, Pho Saigon,
  Taco Loco, Prime Steakhouse) with five voters, Sushi at 3 👍 / 2 👎, Pho only 😐 and 👍, Alex
  vetoing the steakhouse, Jordan capped at $$. Prints the voter link, the host link and the host
  cookie to add in DevTools. `--decide` also decides it.
- **`scripts/simulate-votes.ts`** (`npm run demo:simulate -- --slug X --voters N`): N random but
  realistic ballots (mostly 👍/😐, some 👎 and skips, a third veto something they disliked, some
  budgets, dietary needs and notes). `--seed` repeats the same crowd. Stops cleanly at the
  30-voter limit.
- **Both scripts talk to the running app over HTTP**, not the database, so they work against
  `npm run dev` (whose embedded database only one process may open), docker Postgres or a deploy.
- **Playwright E2E** (`e2e/loop.spec.ts`, `playwright.config.ts`, `scripts/e2e-server.mjs`): host
  creates → copies the link → two voters in separate browser contexts vote → the host's list
  updates → one voter comes back, finds the ballot prefilled and changes it → host decides → the
  result shows Pho Saigon, runner-up Sushi Zen, the veto and budget knockouts and Alex giving
  ground → reload keeps it → Start your own is logged (checked on the dashboard).

**Choices made where the brief left room:**

- **An optional price picker on every option** (in `/new` and the host's Add option). You didn't
  ask for it, but without it a voter's "most I'll spend" could never rule anything out for a
  decision made in the app. It defaults to "Price?" (unknown, never ruled out).
- **Dev-only cookie rule.** In production cookies are always `Secure`, as you specified. In
  `next dev` only, the flag is left off for plain-http LAN addresses, because browsers drop
  `Secure` cookies there and voting and Decide would silently stop working on a phone.
  `allowedDevOrigins` now lists the private LAN ranges and common tunnel domains, otherwise the
  dev server's scripts don't load from another device.
- **The voter list shows for everyone**, not only the host, and polling runs on every open
  ballot page. It replaces the list and options, never a half-filled ballot. If the host decides
  while someone is voting, they see a "decided" notice with a link rather than being pulled away.
- **Start your own goes to `/new?from=slug`**, which keeps the category, instead of a bare `/new`.
- **Host cookie for demo decisions**: `seed-demo` prints the token because an httpOnly cookie
  can't be set from a link. It's the demo's own token, for a decision you just created.
- **The build now caps its memory.** `npm run build` goes through `scripts/next.mjs`, which sets a
  Node heap limit of 45% of the container's memory limit. Without it `npm run check` was killed by
  the kernel (exit 137) at Next's type-check step on this 2 GB machine while the preview server
  was running.

### Files changed

- **Added:**
  - UI: `src/app/new/new-decision-form.tsx`; `src/app/d/[slug]/{room,ballot-form,host-panel,share-panel,voter-list}.tsx`,
    `use-live-decision.ts`; `src/components/{price-select,start-own-button}.tsx`;
    `src/lib/api-client.ts`
  - Scripts: `scripts/seed-demo.ts`, `scripts/simulate-votes.ts`, `scripts/lib/demo-client.ts`,
    `scripts/lib/demo-election.ts`, `scripts/demo.test.ts`, `scripts/e2e-server.mjs`
  - E2E: `e2e/loop.spec.ts`, `playwright.config.ts`
  - `src/server/identity.test.ts`
- **Edited:**
  - `src/app/new/page.tsx`, `src/app/d/[slug]/page.tsx`, `data.ts`, `result/page.tsx`,
    `receipt/page.tsx`, `src/app/layout.tsx` (scroll-behavior attribute)
  - `src/server/identity.ts` (`cookieSecure`, `viewerFromCookies`), the create and ballot routes
  - `next.config.ts` (dev origins), `scripts/next.mjs` (build heap cap)
  - `package.json` / `package-lock.json` (`@playwright/test` 1.65.2; `test:e2e`, `demo:seed`,
    `demo:simulate`; `build` via the launcher), `eslint.config.mjs`, `.gitignore`,
    `.prettierignore`
  - `ARCHITECTURE.md` (§5 Screens, §6 cookies, §10, §11, §13, §14), `README.md`

### Commands run and results

| Command                                                                                 | Result                                                                                                                                                                 |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check` in a clean copy                                                         | ✅ exit 0: typecheck, lint, 156/156 tests, engine:test 60/60 at 100%, build (the 6 API routes plus all pages)                                                          |
| `npm run test:e2e`                                                                      | ✅ 1 passed (about 40 s). Four runs, two of them in clean copies with no build and no database                                                                         |
| `npm run demo:seed -- --url http://localhost:4100 --decide`                             | ✅ "Decided: Pho Saigon beats Sushi Zen."                                                                                                                              |
| `npm run demo:simulate -- --slug … --voters 3`, then `--voters 30` on the same decision | ✅ 3 added (8 voters), then 22 more and a clean stop at the 30-voter limit; bad slug and missing arguments give one-line errors                                        |
| A browser script against the dev server through `http://172.18.0.86:4100`               | ✅ create, share link on the LAN origin, vote, "You're in ✓", prefill after reload, Decide, result. The only console message was a scroll-behavior notice, since fixed |
| `curl` to the same address                                                              | ✅ `Set-Cookie` without `Secure` on the LAN address in dev, with `HttpOnly; SameSite=Lax`                                                                              |
| `npm run lint`, `npm run format:check`, `npm run typecheck`                             | ✅                                                                                                                                                                     |
| `npm audit`                                                                             | 3 high in `effect` (Prisma CLI), unchanged. `@playwright/test` added no findings I saw; not rerun in full                                                              |

Playwright's Chromium needs system libraries this machine doesn't have, so I fetched them into a
scratch folder outside the project for the runs here. On a normal machine
`npx playwright install --with-deps chromium` does it.

### Open issues

1. **The real-phone check is yours** (see above).
2. **The forms can't set option tags.** Price and veto limits work for decisions made in the app,
   but dietary limits only rule out options tagged like `pizza` or `veg-options`, which only the
   API and the seed can set. Until tags are in the forms, a vegetarian voter filters nothing in
   an app-made decision. This is the first thing to add next.
3. **The screens need JavaScript.** There is no no-JS fallback for the forms.
4. **The deadline is a label.** It's saved and shown, but nothing closes voting when it passes.
5. **`test:e2e` isn't part of `npm run check`**: it needs a browser installed and takes about
   40 s. Add it to CI.
6. **No rate limiting** on creating decisions or posting events. Add per-IP limits before a public
   launch.
7. **Host access lives in one browser's cookie.** Clearing it loses host rights, and no screen
   shows a recoverable host link yet.
8. **`receipt_viewed` and receipt sharing aren't logged yet** (Phase 7); only Start your own is.
9. **Preview demo database has leftovers** from my checks: a few "Friday dinner", "Smoke test" and
   "LAN probe" decisions, reachable only by their links.
10. **The committed `.env.*` files went missing once** between sessions (restored). If the preview
    ever says "DATABASE_URL is missing", check they're committed.
11. **Dev databases seeded before Phase 4** need `npm run db:seed` once (old result format).
12. **The original brief was cut off** after "AI verdict w…", so phases 6 and 7 are a proposal.
13. **`docker compose` itself still hasn't run** (no docker here), and there's **no true `npm ci`
    from the network** here. Run `npm ci && npm run check` once in CI or on your machine.
14. **`npm audit`: 3 high** in `effect` (Prisma CLI only), waiting on a Prisma release.
15. **Unknown slugs on pages** get a 404 status, but Next 16 draws that page with JavaScript.
16. **Pinned tooling**, unchanged: ESLint 9, TypeScript 6, `pglite-prisma-adapter` 0.7.2.

## Next action: Phase 6, AI (after your phone check)

1. **Phone check** as above, and tell me if anything is off.
2. **Option tags in the forms** (open issue 2), test first: a tag picker for the dietary-map tags
   (`pizza`, `bakery`, `bbq`, `seafood`, `steakhouse`, `dairy-heavy`, and the "caters" tags
   `veg-options`, `vegan-options`, `gf-options`, `halal`) on `/new` and Add option, plus an E2E
   step where a vegetarian voter rules out a steakhouse.
3. **The AI explanation and ✨ Suggest**, with the template as the fallback (ARCHITECTURE.md §9).
   The Decide transaction already sets `deciding` before writing the result, so the AI call fits
   there; ask the author for the AI key via the platform first.

---

## Phase 4: JSON API ✅ done

Six route handlers under `/api/decisions` (create, read, add option, ballot, decide, events) over
`src/server/writes.ts`, with typed `{ error: { code, message } }` errors, per-decision host and
voter cookies, and `src/domain/explain.ts` (the ≤70-word template explanation). Every write locks
the decision row, so 20 concurrent Decides give one result. Verified on PostgreSQL 16.16: 147/147
tests, the concurrency test fails without the lock, and no response carries a token or token hash.

## Phase 3: Fairness engine ✅ done

Pure `decide()` in `src/domain/engine.ts` (`ENGINE_VERSION` 1.0.0): hard filter (veto, budget,
dietary) with every reason recorded, relaxation dietary → budget (one tier per pass) → vetoes,
maximin scoring, deterministic tie-breaks, compromise ledger, `nobodyHatesIt`. Default dietary map
in `src/domain/dietary.ts`. Purity is lint-enforced for `src/domain`.

Verified at the time: 48 engine tests at 100% coverage (`npm run engine:test`, part of
`npm run check`); a probe file importing Next, Prisma and `node:fs` was rejected by lint;
`npm run check` exit 0 in a clean copy (107/107 tests).

## Phase 2: Data model, contracts & app shell ✅ done

Prisma 7 schema + first migration (7 tables, hand-written CHECKs), a Prisma client over `pg` or
embedded PGlite, `/api/health` with `db: "ok" | "down"`, the Zod contracts, tokens and slugs,
read-only pages on real data (`/new`, `/d/[slug]`, result, receipt, `/dashboard`), and a
three-decision seed.

Verified at the time:

- `npm run db:reset` on PostgreSQL 16.16 (with your consent) and on embedded Postgres;
- every route rendering seed data, unknown slugs 404;
- health `down`/`ok` as Postgres stopped and started;
- no token hash in any page;
- `npm run check` exit 0 in a clean copy (59/59 tests).

## Phase 1: Skeleton ✅ done

Architecture doc, Next.js 16 + TypeScript tooling, Postgres 16 docker setup with a separate test
database, startup env check, health route, home page with a button to `/new`, README and this
file. `npm start` without `DATABASE_URL` or (in production) `TOKEN_PEPPER` prints the "can't
start" message and exits 1.
