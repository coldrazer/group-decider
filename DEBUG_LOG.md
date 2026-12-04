# Debug log

Hardening pass A (December 2, 2026). Each bug: the smallest test that reproduced it, the root
cause, the fix, and where else the same mistake could live. The unit reproductions are in
`src/server/debug-repro.test.ts` and `src/lib/ballot.test.ts`, the browser ones in
`e2e/debug.spec.ts`; all of them failed before their fix and stay as regression tests.

## BUG-1: the result page gave up on the AI text before it could arrive

- **Symptom.** After Decide, the result page polled for the AI-written explanation for 10 s
  from page load, then stopped. The adapter allows two 8 s attempts plus a retry pause, so a
  slow-but-valid verdict (first attempt times out, retry answers at ~15 s) landed after the page
  had stopped looking; the host kept the template until a reload.
- **Reproduced by.** `debug-repro.test.ts › BUG-1`: a page loaded 1 s after Decide must still be
  waiting at 15 s.
- **Root cause.** Two clocks that didn't know about each other: a hard-coded `WAIT_MS = 10_000`
  in the page and the adapter's own timeout and retry in `src/lib/ai/index.ts`.
- **Fix.** `AI_WORST_CASE_MS` is exported by the adapter; `VERDICT_WINDOW_MS` (worst case + 4 s)
  and `agentTextWaitMs()` in `src/server/verdict.ts` work out, on the server, how much of the
  window is left; the page waits exactly that. A reload part-way through waits only for what's
  left; a phone with a wrong clock can't cut it short.
- **Siblings.** Every other timer that waits on the server: dashboard polling (5 s, no deadline),
  ballot polling (until decided), stats (30 s): none waits for a server-side event with its own
  timeout.

## BUG-2: the API accepted a deadline in the past (or years away)

- **Symptom.** `POST /api/decisions` with `deadlineAt` already past created an open decision the
  next auto-decide run would close immediately; only the form checked.
- **Reproduced by.** `debug-repro.test.ts › BUG-2`.
- **Root cause.** The rule lived in the client (`new-decision-form.tsx`), not in the write path.
- **Fix.** `createDecision` refuses a deadline that isn't in the future (server clock) or is more
  than a year out (`MAX_DEADLINE_MS`), with `invalid_input`. The auto-decide tests now age a
  decision by moving its deadline in the database, which is what time passing looks like.
- **Siblings.** Other client-only checks: "at least 2 options" (also in `CreateDecisionInput`),
  duplicate names (also in the database write), name required (also in the contract). None left
  client-only.

## BUG-3: a double tap sent two requests: two voters, two decisions

- **Symptom.** Two taps before a re-render on "Submit my ballot" created two voters named Sam;
  on "Create and get the link", two decisions.
- **Reproduced by.** A browser double click (`button.click(); button.click()` in one task) against
  the running app: 2 ballot POSTs, voters `['Sam', 'Sam']`; 2 create POSTs. Kept as
  `e2e/debug.spec.ts › BUG-3`.
- **Root cause.** The guards read React state (`if (saving) return`), which is only updated on the
  next render; both clicks saw `false`. The server can't tell the two first ballots apart: neither
  carries a voter cookie yet.
- **Fix.** `useActionLock` (`src/lib/use-action-lock.ts`): a ref taken synchronously. Create stays
  locked after success while the next page loads.
- **Siblings, all locked now.** Host: Add option, Decide; dashboard Decide; ✨ Suggest (fetch and
  pick a chip); receipt Download PNG and Share. Decide was harmless (idempotent on the server) but
  is locked anyway.

## BUG-4: client and server disagreed on a field's type (dietary needs)

- **Symptom.** None yet, latent: the ballot form kept dietary needs as `string[]` read back from
  the stored ballot, but `SubmitBallotInput` accepts only the four known needs. A stored need the
  app no longer offers would have made every autosave and "Update my ballot" from that voter fail
  with `invalid_input`.
- **Found by.** Typing every request body with its input contract (`api.*` in
  `src/lib/api-client.ts`); before, `postApi(path, body: unknown)` let any shape through to the
  server. Reproduced by `ballot.test.ts › drops a stored dietary need…`.
- **Fix.** `isDietary` narrows stored needs when a ballot is loaded (`draftFrom`) and on autosave.
- **Siblings.** All six browser endpoints now take typed bodies, and every response is parsed with
  its view contract (`DecisionView`, `SuggestionsView`, `ApiError`) instead of cast: the live poll,
  the explanation poll and the demo scripts' client as well. No other mismatch surfaced.

## BUG-5: Back after Decide showed a live ballot for a decided decision

- **Symptom.** After Decide the host lands on the result; pressing Back restored the cached ballot
  page, prefilled, with an active Decide button, for up to 3 s (until the next poll).
- **Reproduced by.** A browser run against the app: samples every 500 ms after Back showed the
  ballot and Decide for 2.8 s. Kept as `e2e/debug.spec.ts › BUG-5`.
- **Root cause.** `useLiveDecision` only polled on its 3 s interval; a page restored from the
  browser's back/forward cache (or a tab returning from the background) showed its old copy until
  then.
- **Fix.** It polls at once on mount, on `pageshow` and when the tab becomes visible. A save the
  server refuses with `decision_closed` also triggers an immediate refresh, so the page flips to
  "This one's decided" instead of showing an error.
- **Siblings.** The dashboard (`usePoll`) refreshes on mount through its server render and polls
  every 5 s; the result page renders a frozen result. Neither can show an open ballot.

## BUG-6: times were shown in UTC

- **Symptom.** Deadlines, "Decided …" and the receipt's date were formatted on the server in UTC:
  a Pacific-time host who decided at 8 pm on Dec 1 got a receipt dated Dec 2.
- **Reproduced by.** `debug-repro.test.ts › BUG-6`, and `e2e/debug.spec.ts › BUG-6` in a browser set
  to UTC+14.
- **Fix.** `formatWhen` / `formatDay` take a time zone; `<LocalTime>` renders the labelled UTC text
  on the server and switches to the viewer's zone in the browser (`useSyncExternalStore`, so
  hydration doesn't mismatch). The receipt carries `decidedAt` instead of a preformatted day.
- **Siblings.** "Decided in N sec" and the dashboard's "3 h ago" and countdown are durations, not
  calendar times (zone-free). The stats window is deliberately UTC days and says so.

## BUG-7: an async function handed to `setInterval`

- **Symptom.** None observed (the function caught its own errors), but a promise passed where a
  plain callback is expected can turn into an unhandled rejection if that ever changes.
- **Found by.** The new type-aware lint rules (`no-floating-promises`, `no-misused-promises`).
- **Fix.** `setInterval(() => void poll(), …)` in `explanation.tsx`. The rules now guard the whole
  codebase; they found nothing else.

## Checked and found sound

- **Polling after decide or unmount.** `useLiveDecision` stops when decided and on unmount;
  the explanation poll stops when the AI text lands, when its window ends, and on unmount; the
  dashboard stops once nothing is open; toasts clear their timers. Requests in flight are dropped
  (`stopped` ref) or aborted (`usePoll`).
- **Agent verdict UPDATE vs the result page.** The UPDATE only replaces a template
  (`WHERE explanation_source = 'template'`) and never touches the winner or ledger; the page's
  poll reads the whole frozen result, so it sees either the template or the AI text, never a
  mix. The remaining race was the timing (BUG-1).
- **"Decided in".** Computed from two `timestamptz` values as epoch milliseconds, so it's
  zone-free; a clock-skewed negative is clamped to 0.
