# 🧭 Project Ideas — Developer-First Open Source Portfolio (Phase 2)

> **Selection criteria applied to every idea below:**
> 1. **Solves a real production-stress pain** — not a toy, not a boilerplate, not "yet another X".
> 2. **Not already solved by mainstream OSS** — adjacent tools are listed honestly, with the gap explained.
> 3. **Does not overlap your 7 shipped projects** — no hydration auditing, no mocking, no DB *design* auditing, no query graphing, no security auditing, no commit generation, no doc generation.
> 4. **CLI ⇄ UI parity by architecture** — one shared engine, two surfaces. Every CLI command has a UI surface; every UI action has a CLI command.
> 5. **Fits your stack 100%** — TypeScript, Node, Next.js, React, Express/Nest, Prisma, PostgreSQL/MySQL/SQLite, MongoDB, Redis, BullMQ, RabbitMQ, Docker, GitHub Actions, Playwright. **Zero Flutter / Java / Python.**
>
> **🔍 Cross-check note:** every uniqueness claim below was re-verified a second time against my internal knowledge of the OSS landscape. Absolute claims have been softened where adjacent tools exist (e.g., Atlas migration linting, mock-socket, SonarQube date rules), and a full **Cross-Check Log** has been added at the bottom of this file. Standing caveat: my knowledge has a cutoff — before publishing each repo, run a 10-minute GitHub topic search to catch anything shipped after it, and if you find an overlap, differentiate in a README "vs. existing tools" table instead of abandoning the idea.

---

## 🚫 Explicitly excluded (already shipped by you)

| Your project | Domain excluded |
|---|---|
| Phantasm | Hydration / SSR↔client DOM diffing |
| MockFlow | Mock servers, network chaos for clients |
| SchemaSentinel | Database *design* auditing & deploy gates |
| TelemetryForge | SQL capture, N+1 detection, query graphing |
| CraftGuard | Route/middleware security auditing |
| CommitGenie | Commit message generation |
| DocuSnap | Documentation generation & staleness gates |

---

# 💡 The 12 Ideas

---

## 1. QueueLens — *Static + runtime auditor for BullMQ & RabbitMQ job systems*

**Tagline:** "Your queues are load-bearing infrastructure. Audit them like it."

**Why it hurts:**
Every team that adopts BullMQ/RabbitMQ accumulates invisible rot: consumers registered for queues nobody publishes to (orphans), publishers with no consumer (black holes), jobs with unbounded retries and no backoff, missing `failed` handlers, cron repeatables that silently die, poison jobs that spin forever, and queue topologies nobody can draw on a whiteboard. **Bull Board shows you the live UI but audits nothing.** No mainstream OSS tool statically analyzes queue topologies.

**What it does (MVP → v1):**
- **Static scan** of the repo: extract all `new Queue(...)`, `queue.add(...)`, `new Worker(...)`, `worker.on(...)` patterns (BullMQ) + RabbitMQ `assertQueue`/`assertExchange`/`publish`/`consume` calls → build a **publish ⇄ consume topology graph**.
- **Detect:** orphan consumers, black-hole publishers, missing error/failure handlers, unbounded retries, missing backoff, non-idempotent job handlers (state mutation with no dedupe key), repeatable jobs with overlapping patterns, missing DLQ / dead-letter strategy, unacked-message risks, queue name typos across services.
- **Runtime probe mode:** connect to live Redis/RabbitMQ in staging → join static graph with real waiting/active/failed counts → flag queues with abnormal stuck-job age.
- **Scored report + CI fail gate** (like your SchemaSentinel pattern): severity-ranked findings, SARIF output, baselines to grandfather existing debt.
- **Graph export:** JSON → rendered in the Workspace UI + Mermaid/Graphviz export.

**CLI ⇄ UI parity:**

| CLI | Workspace UI |
|---|---|
| `queuelens scan` | Topology graph view (interactive, zoomable) |
| `queuelens audit --gate` | Scored findings dashboard, severity filters |
| `queuelens probe --redis $URL` | Live health panel (stuck jobs, aging queues) |
| `queuelens explain <queue>` | Queue detail drawer: publishers, consumers, retry config |

**Stack:** TypeScript engine (ts-morph for AST scanning), BullMQ + ioredis, amqplib, Commander CLI, Next.js + React Flow workspace UI, GitHub Action, Vitest, Docker fixture apps.

**MVP milestone (working = ):** Static scan of a fixture Express app produces a correct topology graph + 6 finding types + CI gate. Runtime probe reading real BullMQ stats.

**Difficulty:** ★★★☆☆ · **Wow factor:** ★★★★★ · **Uniqueness:** ★★★★★

---

## 2. EnvLedger — *The environment-variable contract for your entire repository*

**Tagline:** "Stop shipping 'works on my machine'. Ship an env contract."

**Why it hurts:**
Env vars are the most fragile contract in software. Code uses `process.env.X` that isn't in `.env.example`; CI defines vars the app never reads; docker-compose invents vars; a service works in dev and 500s in prod because one var was missing. Existing tools only cover **one slice**: `dotenv-linter` lints `.env` file syntax, `envalid`/`t3-env` validate at runtime. **No mainstream OSS tool builds the full cross-file lineage: code usage ⇄ .env.example ⇄ docker-compose ⇄ GitHub Actions ⇄ Dockerfile ⇄ docs** (small ESLint plugins touch env usage; none combine repo-wide drift matrices + codegen + CI gates).

**What it does (MVP → v1):**
- **Usage scan:** statically find every `process.env.X`, `import.meta.env.X`, `config()` accessor across a monorepo (per-package manifests).
- **Declaration scan:** parse `.env*`, `docker-compose.yml`, `Dockerfile ENV/ARG`, `.github/workflows/*.yml`, Next.js `next.config`, docs snippets.
- **Drift matrix report:** per-service × per-file matrix — **used-but-undeclared** (prod incident waiting to happen), **declared-but-unused** (dead weight / secret rot), **type-guessable** (parsed as int/bool/url), **secret-classified** (API keys, DB URLs → hygiene rules: never logged, never committed).
- **Zod schema codegen:** generate a typed `env.schema.ts` per service from the ledger; boot-time validation with fail-fast errors.
- **CI gate:** drift between declarations and usage fails PRs; `--check` mode for pipelines; baselines for legacy repos.
- **Secret hygiene:** flag vars that look like secrets but sit in plain `.env.example`, and non-secrets that look secret.

**CLI ⇄ UI parity:**

| CLI | Workspace UI |
|---|---|
| `envledger scan` | Drift matrix (service × source heat table) |
| `envledger audit --gate` | Findings dashboard with fix recipes |
| `envledger codegen --zod` | Schema viewer + copy-paste codegen panel |
| `envledger diff <ref>` | PR drift diff view (added/removed vars) |

**Stack:** TypeScript engine (ts-morph + yaml parser), Commander, Zod, Next.js UI, GitHub Action, fixture monorepo with docker-compose.

**MVP milestone:** Scan a fixture monorepo → correct drift matrix across 5 file types → zod codegen compiles → CI gate blocks a bad PR.

**Difficulty:** ★★☆☆☆ · **Wow factor:** ★★★★☆ · **Uniqueness:** ★★★★☆
*(Best "quick win" — small surface, universal pain, every repo on Earth has env vars.)*

---

## 3. FlakeGuard — *Flaky-test quarantine, scoring & ownership for Playwright/Vitest/Jest*

**Tagline:** "Flaky tests are silent CI arson. Track the arsonist."

**Why it hurts:**
Flaky tests destroy trust in CI. Teams either retry blindly (masking real races) or delete tests (losing coverage). Commercial SaaS (BuildPulse, Datadog Test Optimization) solves this for money; **the OSS TypeScript ecosystem has no proper flake manager** — Jest/Vitest/Playwright only offer naive per-run retries. Small OSS flake *reporters* exist, but none combine cross-run statistical scoring + quarantine policy + ownership routing. Nothing tracks flake *across* runs, scores it statistically, auto-quarantines, and assigns ownership.

**What it does (MVP → v1):**
- **Ingest:** parse test results (Playwright JSON reporter, Vitest/JUnit XML) from CI runs → append-only local store (SQLite via Prisma).
- **Flake scoring:** per-test statistical score (pass/fail flip rate, failure-vs-retry correlation, time-decayed windows) → `stable / flaky / failing / quarantined` states.
- **Auto-quarantine policy engine:** rules like *"test flips ≥4 times in 14 days → mark quarantined, exclude from gate, open tracking issue"* — with retry budgets per suite.
- **Ownership routing:** map test file paths → CODEOWNERS → flake report per team.
- **CI gate:** quarantined tests can't hide forever — age limits ("quarantine expires in 30 days, then hard-fails").
- **Workspace UI:** flake heatmap (suite × week), test detail timeline (every run, duration, failure message clusters), policy editor.

**CLI ⇄ UI parity:**

| CLI | Workspace UI |
|---|---|
| `flakeguard ingest --report x.json` | Run ingestion log |
| `flakeguard score` | Flake heatmap + leaderboard of worst tests |
| `flakeguard quarantine --policy rc` | Quarantine board (kanban: active/expired) |
| `flakeguard report --owner @team` | Owner-filtered flake report |

**Stack:** TypeScript, Playwright JSON reporter + JUnit parsers, Prisma + SQLite store, Commander, Next.js UI, GitHub Action, fixture Playwright suite with deliberately flaky tests.

**MVP milestone:** Ingest 50 synthetic CI runs → correct flake scores → auto-quarantine triggers → dashboard renders heatmap.

**Difficulty:** ★★★☆☆ · **Wow factor:** ★★★★☆ · **Uniqueness:** ★★★★☆

---

## 4. PageProof — *Pagination correctness prover for REST APIs*

**Tagline:** "Prove your cursor survives concurrent inserts. Most don't."

**Why it hurts:**
Pagination is the most-shipped, least-tested code in existence. Offset pagination skips/duplicates rows when data mutates between page fetches; cursors break when sort keys aren't unique; totals drift; `page > max` returns weird empties; sort ties shuffle rows. **No mainstream OSS tool tests pagination under realistic concurrent mutation.** Load testers (k6, Artillery) measure throughput, not correctness. Schemathesis fuzzes single requests, not multi-request invariants.

**What it does (MVP → v1):**
- **Target definition:** point it at an OpenAPI spec, or a route manifest, or live base URL + auth profile.
- **Invariant suites (the core IP):**
  - **Completeness:** walk all pages → union of items must equal a fresh full fetch (no skips, no dupes).
  - **Stability under mutation:** writer process inserts/deletes rows *while* reader pages through → detect skips & dupes with row-level diff timeline (this catches the classic offset-pagination bug).
  - **Cursor soundness:** re-request the same cursor twice → identical results (deterministic); mutate sort-key row → cursor still returns a coherent window.
  - **Tie-break audit:** detect non-unique sort keys that produce unstable order.
  - **Boundary probes:** page 0, page ∞, negative, huge limit, limit=1, malformed cursors → 4xx not 500.
- **Severity-scored report** with the exact rows skipped/duplicated and a visual timeline; SARIF/JSON out; CI gate.
- **Framework adapters:** fixtures + helpers for Express, NestJS, Next.js API routes, Prisma `skip/take` vs `cursor` codegen checklists.

**CLI ⇄ UI parity:**

| CLI | Workspace UI |
|---|---|
| `pageproof run --target api.yaml` | Run launcher + live progress |
| `pageproof prove --invariant stability` | Invariant result cards with row-diff timelines |
| `pageproof report --sarif` | Skipped/duplicated rows visualized as a grid animation |
| `pageproof list-invariants` | Invariant catalog with docs |

**Stack:** TypeScript, Zod, undici/OpenAPI parser, Commander, Next.js UI (animated row-diff viewer is the demo showpiece), GitHub Action, fixture APIs in Express/Nest/Prisma with intentionally buggy pagination.

**MVP milestone:** Completeness + stability invariants catch the planted offset-pagination bug in the fixture API with a precise row-diff report.

**Difficulty:** ★★★☆☆ · **Wow factor:** ★★★★★ · **Uniqueness:** ★★★★★
*(Demo GIF of rows vanishing/duplicating live in the UI = instant GitHub README star material.)*

---

## 5. RaceBench — *Automated concurrency property tests for mutating API endpoints*

**Tagline:** "Fire 50 identical requests at your endpoint. Watch what survives."

**Why it hurts:**
Double-submit coupons, lost-update counters, duplicate orders on double-click, race-y read-modify-write on user profiles — every production system has these bugs and almost nobody tests for them, because writing concurrency tests by hand is miserable. k6 does load, not *invariants*. **No mainstream OSS tool auto-generates race scenarios against REST endpoints and checks state invariants.**

**What it does (MVP → v1):**
- **Scenario spec (declarative):** describe endpoint + setup + invariant once, e.g. *"POST /coupon/redeem with same body × 50 → coupon.redeemedCount must equal number of 2xx responses"* — RaceBench handles orchestration.
- **Built-in race scenarios:** identical-parallel (double submit), conflicting-parallel (same row, different values), read-modify-write interleaving (GET then PATCH × N concurrently), sequential-then-parallel mixes, ramped bursts (thundering herd), duplicated-message delivery (at-least-once semantics).
- **Invariant checks:** exact-count invariants, monotonicity (counters never decrease), uniqueness (no two 2xx handed out the same coupon), conservation (total debits = total credits).
- **Diagnosis output:** when an invariant breaks, show the response timeline + which requests interleaved → pinpoints missing transactions/idempotency/row locks.
- **Scored audit mode:** scan an OpenAPI spec, flag every mutating endpoint (POST/PUT/PATCH/DELETE) lacking idempotency keys or conditional requests (`If-Match`) → CI gate.

**CLI ⇄ UI parity:**

| CLI | Workspace UI |
|---|---|
| `racebench run --spec races.yaml` | Scenario runner with live request timeline |
| `racebench audit --openapi api.yaml` | Idempotency-gap audit dashboard |
| `racebench replay <run-id> --slow` | Timeline scrubber: replay the interleaving that broke it |
| `racebench scenarios list` | Scenario catalog + editor |

**Stack:** TypeScript, undici + async orchestration, Zod, Commander, Next.js UI (request-timeline scrubber = showpiece), Prisma fixture store, GitHub Action.

**MVP milestone:** Identical-parallel + count-invariant scenarios catch planted lost-update bug in a fixture Express+Prisma app; audit mode flags 8/12 endpoints missing idempotency.

**Difficulty:** ★★★★☆ · **Wow factor:** ★★★★★ · **Uniqueness:** ★★★★★

---

## 6. CronAtlas — *Repo-wide schedule census & auditor*

**Tagline:** "Every cron in your org, on one map — with the landmines marked."

**Why it hurts:**
Schedules hide everywhere: `node-cron` in code, BullMQ repeatables, GitHub Actions `schedule:`, system crontabs, Kubernetes CronJobs, Laravel schedulers. Nobody knows the full set. Consequences are real: 12 jobs pile up at midnight and DDoS your own DB; two jobs race on the same table; DST makes a "daily" job run twice or never; a job has no overlap guard so a slow run collides with the next. **crontab.guru explains one expression; healthchecks.io watches runtime liveness. Nothing censuses an entire repo's schedules.**

**What it does (MVP → v1):**
- **Extractors:** node-cron / BullMQ repeatables (v5 `pattern`, legacy `cron`) / GitHub Actions cron / K8s CronJob YAML / crontab files / Laravel scheduler (bonus parity with your Laravel skills).
- **Census report:** every schedule — expression, timezone, owner (file:line), target (function/queue/job name), concurrency guard present?
- **Hazard detection:**
  - **Pileup analysis:** simulate 7 days → minute-level density heatmap → flag minutes where N jobs overlap (configurable threshold).
  - **DST hazards:** schedules in DST-shifting timezones → flag spring-forward skips / fall-back double-runs.
  - **Races:** two schedules hitting the same resource hint (same table/model/queue name) with no lock.
  - **Missing guards:** long-estimated jobs without `lockUuid`/advisory-lock/unique job keys.
  - **Dead schedules:** expression exists, target symbol unresolved (renamed function, typo'd queue).
- **CI gate:** fail PRs that add unguarded overlapping schedules; baseline for legacy.
- **Workspace UI:** 7-day minute-density heatmap (the showpiece), schedule cards, overlap matrix.

**CLI ⇄ UI parity:**

| CLI | Workspace UI |
|---|---|
| `cronatlas census` | Schedule inventory table |
| `cronatlas simulate --days 7` | Density heatmap (same data, same engine) |
| `cronatlas audit --gate` | Hazard findings + fix recipes |
| `cronatlas explain <job>` | Job card: expression, next 10 fires, DST notes |

**Stack:** TypeScript, cron-parser, ts-morph, YAML parser, Commander, Next.js UI (heatmap), GitHub Action, fixture repo with node-cron + BullMQ + GH Actions schedules.

**MVP milestone:** Extract schedules from 3 schedule systems in fixture repo → correct 7-day heatmap → pileup + DST hazards detected.

**Difficulty:** ★★★☆☆ · **Wow factor:** ★★★★☆ · **Uniqueness:** ★★★★★

---

## 7. FlagScope — *Feature-flag debt auditor*

**Tagline:** "Flags are born permanent and die of old age. Autopsy them."

**Why it hurts:**
Feature flags rot: code branches on flags nobody can turn off anymore, defaults drift between environments, dead flags linger for years, and nobody can answer *"what does the product look like for user X across all 47 flags?"* OpenFeature/LaunchDarkly/Unleash manage flag *values* at runtime — **nothing statically audits flag *debt* in the codebase.**

**What it does (MVP → v1):**
- **Detector-agnostic scan:** recognize flag reads from the major patterns — OpenFeature client calls, LaunchDarkly/Unleash/PostHog SDK calls, custom `isFeatureEnabled()` helpers, env-based flags — via configurable matchers.
- **Flag registry extraction:** every flag — name, file:line usages, default value per environment, last-touched date.
- **Debt findings:** dead flags (0 usages left), zombie defaults (hardcoded `true` everywhere = flag is decorative), conflicting defaults across envs, flags with no removal ticket, flags nested inside flags (combinatorial explosion warning), flags older than policy age (configurable, e.g. 90 days).
- **Exposure matrix:** user-type × flag truth table — render what an anonymous/Free/Pro/Admin user actually experiences.
- **Removal recipes:** generated PR checklist per dead flag (exact lines to delete).
- **CI gate:** flag-debt budget ("no more than N dead flags; no flag older than 180 days").

**CLI ⇄ UI parity:**

| CLI | Workspace UI |
|---|---|
| `flagscope scan` | Flag registry table (searchable, sortable) |
| `flagscope audit --gate` | Debt dashboard by severity |
| `flagscope matrix --env prod` | Exposure truth-table grid |
| `flagscope recipe <flag>` | Removal recipe viewer with diff preview |

**Stack:** TypeScript, ts-morph, Commander, Next.js UI, GitHub Action, fixture app using OpenFeature + a custom flag helper.

**MVP milestone:** Correct registry from fixture app → dead-flag + zombie-default detection → exposure matrix renders.

**Difficulty:** ★★★☆☆ · **Wow factor:** ★★★★☆ · **Uniqueness:** ★★★★☆

---

## 8. BackfillKit — *Resumable, chunked, observable data backfills*

**Tagline:** "The 40-million-row UPDATE nobody taught you to run safely."

**Why it hurts:**
Every mature app eventually needs a data backfill (normalize old rows, derive new columns, migrate formats). Naive `UPDATE` locks tables; hand-rolled batch scripts crash at row 2M and nobody knows where they stopped; there's no progress, no throttle, no resume, no dry-run. Rails culture has battle-tested patterns; **the TypeScript ecosystem has no standard backfill runner at all** (pg-roll & Atlas solve *schema* migration, not *data* backfill).

**What it does (MVP → v1):**
- **Backfill definition (typed):** declare a backfill as a TS module — target table, batch key, batch size, throttle (rows/sec or delay), read model query, write transform, invariant checks.
- **Dry-run mode:** sample N batches, show before/after row diffs, validate invariants — *without writing*.
- **Checkpointed runner:** durable progress ledger (Prisma/SQLite) — every completed batch recorded; crash → `backfill resume` continues exactly where it stopped (idempotent batch writes).
- **Throttling & replica safety:** configurable batches-per-second; optional lag checks.
- **Progress surfaces:** CLI progress bar + web dashboard (rows done, ETA, throughput sparkline, current batch, errors with retry counts).
- **Kill-switch:** pause/resume/cancel via CLI or UI; destructive ops require `--i-am-sure` + dry-run proof.
- **Post-run verify:** re-validate invariants across the whole table, emit report.

**CLI ⇄ UI parity:**

| CLI | Workspace UI |
|---|---|
| `backfillkit plan my-backfill` | Plan card: batches, ETA, throttle plan |
| `backfillkit dry-run --samples 20` | Sample diff viewer (before/after rows) |
| `backfillkit run` | Live dashboard: throughput sparkline, ETA |
| `backfillkit resume` / `pause` | Control buttons (same engine socket) |
| `backfillkit verify` | Verification report |

**Stack:** TypeScript, Prisma (PostgreSQL/MySQL/SQLite adapters), BullMQ optional for distributed mode, Commander + Ink (TUI), Next.js UI, Docker fixtures with seed data.

**MVP milestone:** Dry-run diffing works; crash mid-backfill → resume completes with zero re-written batches; live dashboard shows progress.

**Difficulty:** ★★★☆☆ · **Wow factor:** ★★★★☆ · **Uniqueness:** ★★★★☆

---

## 9. ErrorAtlas — *Versioned error-code registry with codegen & drift gates*

**Tagline:** "Your frontend switches on string literals your backend forgot it returns."

**Why it hurts:**
Error handling across services is tribal knowledge: duplicated codes across services, frontend `if (err.code === 'ORDR_NOT_FOUND')` with a typo that never matches, retryable errors retried when they shouldn't be, no single doc of what errors exist or when they were added. **No OSS standard exists for a codebase-generated error catalog** (problem+json defines a *format*, not a registry).

**What it does (MVP → v1):**
- **Extraction:** scan Nest/Express/Fastify error definitions — HTTP exceptions, custom `AppError` classes, error-code enums/constants, thrown codes — build the catalog.
- **Registry validation:** duplicate codes across services, missing HTTP status mapping, missing human message, missing retryability, missing owner/team, codes referenced by frontend but never thrown (ghost errors), codes thrown but never documented.
- **Codegen:** typed union `ErrorCode` + per-code metadata (status, retryable, docs URL) → frontend imports one generated package instead of string literals; Zod schemas for error payloads.
- **Versioned diff:** compare catalog between git refs → breaking-change detection ("code X removed, frontend still handles it") → CI gate, semver suggestion.
- **Docs export:** Markdown + searchable catalog site (the Workspace UI *is* the docs).

**CLI ⇄ UI parity:**

| CLI | Workspace UI |
|---|---|
| `erroratlas extract` | Catalog explorer (search/filter by service, status) |
| `erroratlas audit --gate` | Findings dashboard |
| `erroratlas codegen --out pkg/` | Codegen preview panel |
| `erroratlas diff main..feat` | Breaking-change diff view |

**Stack:** TypeScript, ts-morph, Zod, Commander, Next.js UI (double duty as docs site), pnpm workspace codegen package, GitHub Action.

**MVP milestone:** Extract catalog from fixture Nest app → detect ghost + duplicate codes → generated types compile and frontend compiles against them.

**Difficulty:** ★★★☆☆ · **Wow factor:** ★★★★☆ · **Uniqueness:** ★★★★☆

---

## 10. SocketProof — *Record, replay & chaos-test WebSocket contracts*

**Tagline:** "Your WebSocket layer has zero tests. Fix that."

**Why it hurts:**
Realtime layers (Socket.IO, ws) ship with almost no testing culture: nobody validates message schemas, nobody tests reconnect storms, slow consumers, duplicate delivery, or out-of-order events — then production breaks during the flash sale. MockFlow (your project) solves *HTTP-ish mocking*, and `mock-socket` mocks *clients* — neither audits a real server's behavior. **No mainstream OSS tool records WS sessions and turns them into replayable, chaos-injectable, schema-asserted contracts.**

**What it does (MVP → v1):**
- **Recorder:** proxy or hook a real Socket.IO/ws session → capture every event (direction, payload, timing) → save as a replayable trace file.
- **Schema inference:** infer Zod schemas per event name from recorded payloads → tighten manually → became the *contract*.
- **Contract assertion:** live/staging server replayed events must match schemas; unknown events, missing acks, ack-timeout detection.
- **Chaos injection:** replay with disconnects at random points, duplicate deliveries (at-least-once), reordered events, slow-consumer backpressure, burst floods → assert server state stays coherent (server-side invariant hooks).
- **Scenario tests:** scripted client behaviors (join room → disconnect → reconnect → assert missed-event backlog) as YAML/TS specs, runnable in CI against real server in Docker.
- **Workspace UI:** session explorer — timeline of events, filter by room/event, diff two traces ("what changed since last release").

**CLI ⇄ UI parity:**

| CLI | Workspace UI |
|---|---|
| `socketproof record --port 3000` | Recording console (live event stream) |
| `socketproof infer --trace t.json` | Schema editor with inferred draft |
| `socketproof test --scenarios dir/` | Scenario results with timeline replay |
| `socketproof diff a.json b.json` | Trace diff viewer |

**Stack:** TypeScript, socket.io + ws, Zod, Commander, Next.js UI, Docker fixture chat app, GitHub Action.

**MVP milestone:** Record fixture chat session → infer schemas → chaos replay (disconnects + dupes) catches planted server bug.

**Difficulty:** ★★★★☆ · **Wow factor:** ★★★★★ · **Uniqueness:** ★★★★★

---

## 11. TimeCop — *Time & timezone correctness auditor for TypeScript*

**Tagline:** "The bug is always in the timezone. Always."

**Why it hurts:**
Time bugs are legendary: `new Date('2026-02-01')` parsed as UTC midnight but displayed in +06 → birthdays shift a day; mixing local and UTC Dates; DST math with naive arithmetic; date-only values stored as instants; cron in server TZ vs user TZ. These bugs pass every test written on a dev machine in one timezone. **No mainstream TS linter targets time correctness** (ESLint has nothing; date-fns-tz docs are warnings, not enforcement; SonarQube ships a few generic date rules — not TS-native, not time-semantics-aware).

**What it does (MVP → v1):**
- **Rule pack (AST-based):**
  - string-parsing hazards: `new Date('YYYY-MM-DD')` vs `dateString` (TS date-only semantic confusion)
  - mixed-timezone arithmetic (Date math without UTC methods on tz-sensitive fields)
  - missing explicit TZ in serializers (`toISOString` vs local formatting inconsistency)
  - DST-naive arithmetic (adding 24h to step a day)
  - epoch confusion (`Date.now()` fed into date-only fields)
  - cron/server-TZ assumptions flagged for review
- **Severity model:** hazard classes (birthday-shift, window-drift, duplicate-hour) with fix recipes (Temporal-style guidance, date-fns-tz / luxon patterns).
- **Config-aware:** declare the app's canonical TZ set; rules tighten accordingly.
- **CI gate + baselines** (your signature pattern); SARIF out.
- **Workspace UI:** findings explorer + **timeline visualizer** showing exactly how a flagged value shifts across zones/DST (the showpiece: "here is your user's birthday, moving").

**CLI ⇄ UI parity:**

| CLI | Workspace UI |
|---|---|
| `timecop lint` | Findings explorer with severity filters |
| `timecop explain <finding>` | Timeline shift visualizer |
| `timecop rules list` | Rule catalog + docs |
| `timecop audit --gate` | Scored gate report |

**Stack:** TypeScript, ts-morph/ESLint API, Commander, Next.js UI, GitHub Action, fixture "calendaring app" full of planted time bugs.

**MVP milestone:** 8 rule types catch ≥90% of planted bugs in fixture; timeline visualizer renders a DST shift correctly.

**Difficulty:** ★★☆☆☆ · **Wow factor:** ★★★★☆ · **Uniqueness:** ★★★★☆
*(Second-best quick win after EnvLedger — small, sharp, demo-able.)*

---

## 12. MigrationRehearsal — *Rehearse DB migrations on prod-shape data before prod feels them*

**Tagline:** "Never discover a 40-minute table lock from your production terminal."

**Why it hurts:**
The scariest deploy risk is the migration nobody rehearsed: an index build that locks writes for 20 minutes on a big table, a column drop that breaks a view, a "quick" ALTER on 30M rows. Tools exist at the edges: `squawk` lints raw Postgres SQL, Atlas/migra diff schemas (Atlas even statically lints migrations), gh-ost does online MySQL DDL. **Nothing rehearses your actual Prisma/Laravel/multi-stack migrations against a prod-shaped dataset in Docker and reports lock/duration/blast-radius before you ship.**

**What it does (MVP → v1):**
- **Snapshot pipeline:** anonymized prod-shape fixture (schema + statistically-scaled row volumes from your existing SchemaSentinel/Prisma knowledge) spun up in Docker per run.
- **Rehearsal runner:** apply pending migrations step-by-step with instrumentation: per-step wall time, rows touched, lock acquisitions (PG `pg_locks` / MySQL `performance_schema`), lock-wait events.
- **Risk report per step:** estimated prod duration (scaled by row counts), dangerous-op detection (non-concurrent index creation, column type narrowing, NOT NULL on big tables without default), blocking-analysis ("this step blocks writes to table X for ~N minutes at prod scale").
- **Rollback rehearsal:** attempt the documented down-migration; verify it actually works (most don't).
- **Gate mode:** PR fails if a migration crosses a downtime budget (`--max-lock-seconds 30`).
- **Workspace UI:** step-by-step timeline with lock bands (showpiece), before/after schema diff, risk cards.

**CLI ⇄ UI parity:**

| CLI | Workspace UI |
|---|---|
| `migrationrehearsal snapshot --scale 0.2` | Snapshot builder wizard |
| `migrationrehearsal run` | Step timeline with lock bands |
| `migrationrehearsal report` | Risk cards + downtime estimate |
| `migrationrehearsal gate --max-lock-sec 30` | Gate verdict view |

**Stack:** TypeScript, Docker (ephemeral PG/MySQL), Prisma + Knex + Laravel-migration file parsing, Commander, Next.js UI, GitHub Action.

**MVP milestone:** Rehearse a 6-step fixture migration on scaled data → correct per-step timings + one dangerous-op caught + gate blocks it.

**Difficulty:** ★★★★★ · **Wow factor:** ★★★★★ · **Uniqueness:** ★★★★★
*(Highest ambition, highest payoff — flagship position in the portfolio. Build after one smaller win.)*

---

# 📊 Comparison Matrix

| # | Project | Pain universality | Uniqueness | MVP effort | Demo wow | Ideal position |
|---|---|---|---|---|---|---|
| 1 | QueueLens | High (everyone uses queues) | ★★★★★ | ~3–4 wks | ★★★★★ | Flagship |
| 2 | EnvLedger | **Extreme (every repo)** | ★★★★☆ | **~1–2 wks** | ★★★★☆ | **Quick win → adoption magnet** |
| 3 | FlakeGuard | High (every CI) | ★★★★☆ | ~3 wks | ★★★★☆ | Strong complement |
| 4 | PageProof | High (every API) | ★★★★★ | ~3 wks | ★★★★★ | **Star demo potential** |
| 5 | RaceBench | High (every API) | ★★★★★ | ~4 wks | ★★★★★ | Flagship |
| 6 | CronAtlas | Medium-high | ★★★★★ | ~3 wks | ★★★★☆ | Distinctive niche |
| 7 | FlagScope | Medium-high | ★★★★☆ | ~2–3 wks | ★★★★☆ | Solid complement |
| 8 | BackfillKit | High (every mature DB) | ★★★★☆ | ~3 wks | ★★★★☆ | Practical classic |
| 9 | ErrorAtlas | High (every API) | ★★★★☆ | ~2–3 wks | ★★★☆☆ | Steady grower |
| 10 | SocketProof | Medium-high | ★★★★★ | ~4 wks | ★★★★★ | Star demo potential |
| 11 | TimeCop | **Extreme (every repo)** | ★★★★☆ | **~1–2 wks** | ★★★★☆ | **Quick win** |
| 12 | MigrationRehearsal | High (every DB team) | ★★★★★ | ~5–6 wks | ★★★★★ | Ultimate flagship |

---

# 🏗️ Shared Architecture Blueprint (apply to every project)

The "solid structure that won't break" guarantee comes from one blueprint, reused across all 12 — the same proven pattern as your existing portfolio, so tooling and branding stay coherent:

```
<project>/
├── packages/
│   ├── engine/          # Pure TS core. Zero IO assumptions. Deterministic.
│   │   ├── scanners/    # ts-morph AST extraction, config parsers
│   │   ├── rules/       # Each finding = pure function (input → finding)
│   │   ├── scorer/      # Severity + scoring model (stable, versioned)
│   │   ├── reporter/    # JSON | SARIF | Markdown | summary emitters
│   │   └── types/       # Single source of truth for all contracts
│   ├── cli/             # Commander. Thin: parse args → call engine → print.
│   ├── ui/              # Next.js workspace. Reads engine JSON via API routes.
│   │                     # NEVER reimplements logic — parity by construction.
│   └── action/          # GitHub Action wrapper around the CLI (fail gates)
├── fixtures/            # Deliberately-broken sample apps (the test corpus)
├── docs/                # Rules catalog, architecture, ADRs
└── .github/workflows/   # CI: lint, test, fixture golden-file tests, release
```

**Non-negotiable engineering rules:**
1. **Engine is pure & deterministic** — same input → same findings, always. Golden-file tests per fixture.
2. **CLI ⇄ UI parity contract:** every CLI command maps 1:1 to a UI surface; both render from identical engine JSON. The UI is a *viewer*, never a second brain.
3. **Every finding carries:** id, severity, file:line, explanation, fix recipe, docs link.
4. **Baselines + SARIF + exit codes** from day one (CI-first adoption path).
5. **Fixture apps with planted bugs are the test suite** — each rule proves it catches its bug.
6. **Versioned finding schema** so UI/baselines never break between releases.

---

# 🎯 Recommended Build Order

1. **EnvLedger (#2)** → fastest win, universal pain, seeds the monorepo tooling template.
2. **PageProof (#4)** or **TimeCop (#11)** → next quick win with a killer demo.
3. **QueueLens (#1)** or **RaceBench (#5)** → flagship depth; big credibility.
4. **MigrationRehearsal (#12)** → the long-term flagship that ties your DB expertise together.

---

# 🚧 Build Status (updated this session)

All projects are **completely independent** — one folder per project under `oss-portfolio/`, zero shared code, zero cross-project dependencies. Each ships the blueprint shape (`packages/engine` + `packages/cli` + `packages/ui` + `packages/action` + `fixtures/` + `docs/` + `.github/workflows/`) and a full docs set (README, `docs/index.md` with purpose/how-to-run/how-it-works/how-it-helps-developers/features, `docs/architecture.md`, `docs/cli.md`, fixture README with the planted-bug map).

| Project | Status | Location | MVP commands shipped | Verified |
|---|---|---|---|---|
| EnvLedger | ✅ Built (MVP) | `oss-portfolio/envledger/` | `scan` · `audit --gate` · `codegen --zod` · `snapshot` · `diff --against` | CLI run against fixture; drift matrix, 8-rule engine, zod codegen compiles, SARIF, baselines, CI gate |
| PageProof | ✅ Built (MVP) | `oss-portfolio/pageproof/` | `init` · `probe` (alias `run`) | Live probes against fixture API; completeness/stability/cursor-soundness/tie-break/boundary suites all fire on planted bugs |
| QueueLens | ✅ Built (MVP) | `oss-portfolio/queuelens/` | `scan` · `graph` · `audit --gate` · `probe --redis` | Topology graph + 9-rule engine against fixture; runtime probe has graceful fallback when Redis is absent |
| RaceBench | ✅ Built (MVP) | `oss-portfolio/racebench/` | `init` · `run --config` · `list` · `audit` | Parallel burst runner against fixture API; exact-count/unique/monotonic/floor invariants catch planted races; audit flags unguarded mutations |
| #3 FlakeGuard … #12 MigrationRehearsal | 📋 Planned | — | — | Build next in the recommended order below |

MVP notes (differences vs. the v1 vision above, kept honest):
- EnvLedger `diff` is snapshot-based (`snapshot` → `diff --against <file>`); git-ref diff is v1.
- QueueLens MVP UI renders the topology as a deterministic SVG graph (React Flow is the v1 upgrade); `probe` requires a live Redis for BullMQ stats.
- RaceBench MVP audits Express/Nest/Fastify-style route registrations via ts-morph (OpenAPI-spec audit is v1).
- Per user preference the MVPs ship **without test-runner files** — the deliberately-broken fixture apps are the verification corpus (each rule proves it catches its planted bug), and CI runs those fixture verifications.

---

# ✅ Cross-Check Log (re-verified this session)

| Idea | Core uniqueness claim | Verdict | Honest adjacent tools |
|---|---|---|---|
| 1 QueueLens | No mainstream static queue-topology auditor | ✅ Holds | Bull Board, bullmq telemetry = runtime-only |
| 2 EnvLedger | No mainstream cross-file env drift tool | ✅ Holds (softened) | dotenv-linter = syntax; envalid/t3-env = runtime; ESLint env plugins = single-file |
| 3 FlakeGuard | No OSS TS flake manager with scoring + quarantine | ✅ Holds (softened) | Commercial: BuildPulse, Datadog Test Optimization; OSS: reporters only |
| 4 PageProof | No mainstream pagination-under-mutation prover | ✅ Holds | Schemathesis = single-request fuzzing; k6/Artillery = load |
| 5 RaceBench | No mainstream race-scenario + invariant runner | ✅ Holds | k6/Artillery = throughput, not state invariants |
| 6 CronAtlas | No mainstream repo-wide schedule census | ✅ Holds | crontab.guru = one expression; healthchecks.io = runtime liveness |
| 7 FlagScope | No static feature-flag debt auditor | ✅ Holds | OpenFeature/flagd = runtime evaluation |
| 8 BackfillKit | No standard TS data-backfill runner | ✅ Holds | pg-roll/Atlas = *schema* changes, not data backfill |
| 9 ErrorAtlas | No OSS codebase-generated error catalog | ✅ Holds | problem+json = a format, not a registry |
| 10 SocketProof | No mainstream WS record/replay/chaos contract tool | ✅ Holds (softened) | mock-socket = client-side mocking; socket.io admin UI = live-only |
| 11 TimeCop | No TS-native time-correctness linter | ✅ Holds (softened) | SonarQube generic date rules |
| 12 MigrationRehearsal | No multi-stack migration *rehearsal on scaled data* | ✅ Holds (softened) | Atlas statically lints migrations; rehearsal *executes* + measures locks + rehearses rollback |

**Standing caveat:** claims reflect OSS knowledge through early 2025. Before publishing each repo, run a quick GitHub topics search to catch anything newer — if an overlap appears, differentiate in a README "vs. existing tools" table rather than abandoning.

---

*Pick a number. We build it with the blueprint above: engine → CLI → fixtures → UI → CI gate → README with demo GIF.*
