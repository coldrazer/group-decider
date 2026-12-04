# Group Decider

![Group Decider. The option nobody hates.](./docs/banner.jpg)

Settle group decisions in under a minute. A host shares one link; everyone rates the options
👍/😐/👎, spends one veto and sets their limits; a fairness engine picks the option nobody hates and
everyone gets a **Fairness Receipt** that shows the math.

Licensed for [non-commercial research use only](./LICENSE). Any other use,
including commercial use, needs a separate written license from the copyright holder.

- How it's built and why: [ARCHITECTURE.md](./ARCHITECTURE.md)
- Where things stand: [PROGRESS.md](./PROGRESS.md)

## Screenshots

| Home | Start a decision |
| --- | --- |
| ![Home: settle the group chat in under a minute](./docs/screenshots/home.png) | ![New decision, with Steakhouse locked on because the name says so](./docs/screenshots/new-decision.png) |

| Ballot | Result |
| --- | --- |
| ![Open ballot for Friday dinner](./docs/screenshots/ballot.png) | ![Decided result for Saturday brunch](./docs/screenshots/result.png) |

| Fairness Receipt | Host dashboard |
| --- | --- |
| ![Fairness Receipt for Saturday brunch](./docs/screenshots/receipt.png) | ![Host dashboard of open and decided decisions](./docs/screenshots/dashboard.png) |

## Quick start

Needs Node.js 20.19 or newer, or 22.12 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:3000. With no setup the app uses **embedded Postgres** stored in `./data`,
so nothing else needs to be running. A brand-new dev database is migrated and seeded with demo
data on first start:

| Page                                                          | Shows                             |
| ------------------------------------------------------------- | --------------------------------- |
| `/d/friday27`                                                 | open decision, 2 voters, one veto |
| `/d/thursday`                                                 | open decision, nobody voted yet   |
| `/d/brunch42`, `/d/brunch42/result`, `/d/brunch42/receipt`    | decided, with a frozen result     |
| `/dashboard?host=seed-host-token-dev-only-not-a-secret-00000` | the demo host's dashboard         |

Stop the dev server before `npm run db:reset` (embedded Postgres allows one process at a time).
A dev database seeded before the JSON API phase has demo results in the old format and its result
pages fail: stop the server and run `npm run db:seed` once.

### Use the docker Postgres 16 instead

```bash
npm run db:up                      # Postgres 16 on localhost:5432, creates group_decider + group_decider_test
cp .env.example .env.local         # points DATABASE_URL at the docker database; set TOKEN_PEPPER
cp .env.test.example .env.test.local   # optional: run tests against group_decider_test
npm run db:reset                   # apply migrations + seed demo data
npm run dev
```

`npm run db:down` stops it; data persists in the `pgdata` docker volume. Port taken? Run
`DB_PORT=5433 npm run db:up` and change the port in your `.env*.local` files to match.

## Scripts

| Script                   | What it does                                                                                      |
| ------------------------ | ------------------------------------------------------------------------------------------------- |
| `npm run dev`            | Dev server on `$PORT` or 3000, all interfaces                                                     |
| `npm run build`          | Production build                                                                                  |
| `npm start`              | Serve the production build (applies pending migrations first)                                     |
| `npm run typecheck`      | Generate the Prisma client and Next route types, then `tsc --noEmit`                              |
| `npm run lint`           | ESLint, zero warnings allowed                                                                     |
| `npm test`               | Vitest: unit, database and API integration tests                                                  |
| `npm run engine:test`    | Engine + explanation tests with coverage; fails below 100%                                        |
| `npm run test:e2e`       | Playwright: the loop, ✨ Suggest, keyboard-only, five states, layouts, sharing, dashboard; AI off |
| `npm run test:e2e:ai`    | The same, against the real AI provider: the AI text must land                                     |
| `npm run check`          | typecheck → lint → test → engine:test → build: the gate every phase must pass                     |
| `npm run format`         | Prettier                                                                                          |
| `npm run db:up / down`   | Start / stop the docker Postgres 16                                                               |
| `npm run db:migrate`     | Postgres: `prisma migrate dev` (create + apply). Embedded: apply pending                          |
| `npm run db:reset`       | Wipe `DATABASE_URL`, apply all migrations, seed demo data                                         |
| `npm run db:seed`        | Replace the 3 demo decisions (leaves other data alone)                                            |
| `npm run demo:seed`      | Create "Friday dinner" with 5 voters through a running app; prints the links                      |
| `npm run demo:simulate`  | Add N random ballots to an open decision (`-- --slug X --voters N`)                               |
| `npm run auto-decide`    | Decide every overdue decision (`-- --dry-run` to just list them)                                  |
| `npm run stats`          | The 7-day stats, as on `/dashboard/stats` (`-- --url <app> --key <STATS_KEY>` for a running app)  |
| `npm run receipt:export` | A decision's Fairness Receipt as a 1080×1350 PNG (`-- --slug X [--url] [--out file.png]`)         |

## Configuration

The server validates its environment at boot and **refuses to start** with a list of what's wrong
if anything is missing or malformed:

```
Group Decider can't start: the environment is misconfigured.

  • DATABASE_URL is missing. Set it to a Postgres URL (postgres://user:pass@localhost:5432/group_decider) or an embedded data directory (file:./data/pglite).
```

| Variable             | Required | Example                                                                                                |
| -------------------- | -------- | ------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`       | yes      | `postgres://group_decider:group_decider@localhost:5432/group_decider`, `file:./data/pglite`, `memory:` |
| `TOKEN_PEPPER`       | yes      | 32+ random characters, e.g. `openssl rand -base64 32`. Secret; keep it stable                          |
| `APP_URL`            | no       | `https://decide.example.com` (share links; defaults to the request origin)                             |
| `TEST_DATABASE_URL`  | no       | `postgres://…/group_decider_test` (must end in `_test`; the suite wipes it)                            |
| `AI_PROVIDER`        | no       | `santai`, `anthropic`, `openai` or `off`. Unset: `santai` on the platform, else `off`                  |
| `AUTO_DECIDE_SECRET` | no       | 24+ characters; lets a scheduler call `POST /api/auto-decide`. Unset: the endpoint is off              |
| `STATS_KEY`          | no       | 16+ characters; opens `/dashboard/stats?key=…` and `GET /api/stats`. Unset: no stats page              |

A fresh clone needs no env file. Public, non-secret defaults live in `LOCAL_DEFAULTS`
(`src/lib/env.ts`): embedded Postgres, and a deliberately public `TOKEN_PEPPER` for development
and tests. Production gets a database location and no pepper, and the server refuses to start
in production with a missing or placeholder pepper. Put your own values in `.env.local`, which
is git-ignored and wins over the defaults. Real environment variables win over every file.

**AI is optional.** With `AI_PROVIDER=off` (or no credentials) the app is complete: the template
writes the explanation and ✨ Suggest offers the category's classics. With a provider, a model
writes the explanation after Decide and ideas for ✨ Suggest, never changing a winner or breaking
anyone's limits (ARCHITECTURE.md §9). Provider keys (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`) are
secrets: put them in `.env.local`, never in a committed file. The knowledge base the prompts use is
in `kb/`.

**Deadlines.** `npm run auto-decide` (or `POST /api/auto-decide`) decides every decision whose
deadline has passed and has at least one ballot; schedule it every 15 minutes (ARCHITECTURE.md §9).

Changing `TOKEN_PEPPER` invalidates every stored token: hosts and voters lose access to what they
created from their browser.

## Tests

```bash
npm test
```

By default the database and API tests run against a fresh in-memory embedded Postgres. Set
`TEST_DATABASE_URL` (in `.env.test.local`, see `.env.test.example`) to run them against the docker
Postgres 16 test database instead. CI should do this, since Postgres 16 is the production target.
Test files run one at a time because each embedded Postgres takes a few hundred MB of memory.

## Try the whole loop

With `npm run dev` running:

1. Open `/new`, make a decision, copy the link from the share panel (you're the host).
2. Open the link in other browsers (or a private window) to vote; the host's list fills in live.
3. Press **Decide**: the winner lands, with why, who was ruled out and who gave ground, and the
   Fairness Receipt to download or share.
4. `/dashboard` lists every decision this browser hosts, live: who voted and when, the deadline
   countdown, Decide, and the tally once decided. `/dashboard/stats?key=<STATS_KEY>` shows the
   7-day numbers for the whole app; `npm run stats` prints the same.

Demo data without clicking: `npm run demo:seed -- --decide` creates "Friday dinner", has five
people vote and decides it: Pho Saigon beats Sushi Zen (Sushi has three 👍 but two 👎; Pho only
😐 and 👍). Without `--decide` it leaves the decision open and prints the voter link and the host
cookie to add in DevTools. `npm run demo:simulate -- --slug <slug> --voters 12` piles on random
ballots. Both take `--url` (default `$APP_URL`, else http://localhost:3000).

**On a phone.** Phones on the same Wi-Fi can open `http://<your-computer's-IP>:3000`: the dev
server allows the private LAN ranges, and in development only the cookies skip `Secure` on
plain-http LAN addresses. For HTTPS use a tunnel (ngrok, cloudflared). Production always sets
`Secure` cookies, so serve it over HTTPS.

**End-to-end test.** `npx playwright install --with-deps chromium` once, then `npm run test:e2e`.
It builds the app and runs it on a fresh `data/e2e` database, so stop other heavy processes (a
running `npm run dev` included) on a small (2 GB) machine: the build alone peaks near 1.8 GB.

## API

JSON route handlers under `/api/decisions` (details in ARCHITECTURE.md → Routes → JSON API).
Bodies are `application/json`, validated with the contracts in `src/contracts`; every success
returns the caller's `DecisionView`, every failure `{ "error": { "code", "message" } }`.

| Endpoint                             | Who             | Does                                                             |
| ------------------------------------ | --------------- | ---------------------------------------------------------------- |
| `POST /api/decisions`                | anyone          | Create a decision + options; sets the `gd_host_{slug}` cookie    |
| `GET /api/decisions/{slug}`          | anyone          | Public view; votes hidden until decided                          |
| `POST /api/decisions/{slug}/options` | host or a voter | Add an option (max 12, no duplicate names)                       |
| `POST /api/decisions/{slug}/ballot`  | anyone          | Submit or change your ballot; sets `gd_voter_{slug}`             |
| `POST /api/decisions/{slug}/decide`  | host            | Run the engine and freeze the result (idempotent)                |
| `POST /api/decisions/{slug}/events`  | anyone          | Log a ballot opened, receipt view/share/download, Start your own |
| `GET /api/dashboard`                 | anyone          | The decisions this browser hosts (its host cookies), live data   |
| `GET /api/stats`                     | with the key    | The 7-day stats; `x-stats-key` header or `?key=`                 |

```bash
curl -i -c host.txt -H 'content-type: application/json' localhost:3000/api/decisions \
  -d '{"title":"Friday dinner","category":"food","options":[{"name":"Pho"},{"name":"Tacos"}]}'
curl -i -b host.txt -X POST localhost:3000/api/decisions/<slug>/decide
```

## Health

`GET /api/health` runs `SELECT 1` and reports `db: "ok"` with `200`, or `db: "down"` with `503`
when the database is unreachable or the environment is misconfigured.

```json
{
  "status": "ok",
  "db": "ok",
  "version": "0.1.0",
  "database": { "target": "embedded (data/pglite-dev)", "latencyMs": 0.8 }
}
```

When it's down, `database.error` says why (e.g. `Can't reach database server at 127.0.0.1:5432`),
with credentials stripped.

## Deploying

```bash
npm ci && npm run build && npm start
```

Set `TOKEN_PEPPER` to a secret, and `DATABASE_URL` to a Postgres 16 URL (migrations are applied by
`npm start`) or leave the embedded default and persist the `data/` directory. `npm start` listens
on `$PORT` (default 3000) on all interfaces.
