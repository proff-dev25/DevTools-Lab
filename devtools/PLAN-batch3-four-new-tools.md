# 📦 Plan — Batch 3: the remaining 4 projects (12/12 complete)

> Source: `project-ideas.md`. Of the 12 ideas, 8 are already built and live
> (EnvLedger, PageProof, QueueLens, RaceBench, CronAtlas, FlagScope, ErrorAtlas, TimeCop).
> This plan covers the **4 remaining ideas**, built to the exact same template as the
> existing eight: fully standalone folders under `devtools/`, zero cross-dependencies,
> one engine with CLI ⇄ UI parity, planted-bug fixtures, docs page rendered at
> `GET /api/docs`, and the standing pro-feature set (analyze-any-target input,
> history, export, golden-verified `demo`).

---

## The 4 new projects

| # | Project | Port | One-liner | Idea ref |
|---|---------|------|-----------|----------|
| 9  | **FlakeGuard** | `3109` | Flaky-test quarantine, scoring & ownership for CI test reports | idea #3 |
| 10 | **BackfillKit** | `3110` | Resumable, chunked, observable data backfills with dry-run & verify | idea #8 |
| 11 | **SocketProof** | `3111` | Record, replay & chaos-test WebSocket contracts | idea #10 |
| 12 | **MigrationRehearsal** | `3114` | Rehearse DB migrations against prod-shape stats before prod feels them | idea #12 |

Ports 3109–3111 + 3114 continue the established 3101–3108 sequence. No port conflicts:
each tool owns exactly one port and every other tool is untouched.

---

## Shared template (identical to the existing 8 — replicate, don't reinvent)

```
devtools/<tool>/
├── package.json          # name, 0.1.0, bin, scripts: cli / dev (tsx watch) / demo / typecheck
├── tsconfig.json         # same compiler options as cronatlas
├── bin/<tool>.mjs        # tsx register + import CLI
├── src/
│   ├── engine/           # pure deterministic core: scanners, rules, types, reporter, index
│   ├── server/index.ts   # Express: /api/health + JSON API + static UI + /api/docs
│   ├── cli/index.ts      # Commander: thin wrapper over the engine, exit codes 0/1/2
│   ├── ui/               # index.html + styles.css + app.js (vanilla, no CDNs, __XT_PORT__)
│   └── md.ts             # escape-first markdown renderer (copied per-project, by design)
├── docs/DOCS.md          # purpose, run, how it works, CLI ref, HTTP API table, parity table
├── fixtures/…            # planted-bug demo corpus (the test suite)
├── README.md             # with golden numbers matching `demo` output
└── LICENSE               # MIT
```

Hard rules (same as the existing tools):
1. **PATH RULE** — every filesystem path anchors to `import.meta.url`, never `process.cwd()`.
2. **Engine is pure & deterministic** — same input ⇒ same findings; `demo` verifies golden counts.
3. **CLI ⇄ UI parity** — every CLI command maps to a UI surface; both render identical engine JSON.
4. **Express handler wrapper** `h()` + `Cache-Control: no-store` + `__XT_PORT__` template guard.
5. **UI fetch wrapper** — every request appends `XTransformPort=<window.XT_PORT>` (gateway parity).
6. Deps: `commander` + `express` only (SocketProof additionally uses `ws`). Nothing else.

---

## 9. FlakeGuard (3109) — flaky-test quarantine, scoring & ownership

**Engine**
- **Ingest adapters**: FlakeGuard canonical JSON (`{runId, startedAt, suite, tests:[{file,name,status,durationMs,retries}]}`), Playwright JSON reporter, JUnit XML (regex-tolerant `<testcase>` extraction). Ingest a single file or a directory of run files.
- **Store**: append-only JSONL at `<tool>/data/runs.jsonl` + derived `data/state.json` (survives restarts, still zero external services).
- **Flake scoring** (per test, time-decayed, half-life 14 days): flip rate, failure rate, retry correlation → score 0–100 → state `stable | flaky | failing | quarantined`.
- **Rules** (each proven by the fixture): F001 flip-rate flake, F002 chronic failure, F003 quarantine expired, F004 retry budget exceeded, F005 unmapped owner (CODEOWNERS), F006 low-confidence verdict (too few runs).
- **Policy engine**: `flakeguard.policy.json` (thresholds, minRuns, quarantineDays, retryBudget) → auto-quarantine with expiry dates + ledger.
- **Ownership**: parse CODEOWNERS → per-owner flake report.

**CLI** `ingest <dir|file>` · `score` · `quarantine list|apply` · `report --owner @team` · `gate --max-score` · `policy show|set` · `demo`

**HTTP API** `GET /api/health` · `GET /api/report` · `POST /api/ingest {path|json}` · `POST /api/reset` · `GET /api/tests` · `GET /api/heatmap` · `GET /api/quarantine` · `POST /api/quarantine/apply` · `GET /api/owners` · `GET /api/policy` · `POST /api/policy` · `GET /api/history` · `GET /api/export?format=json|md|csv` · `GET /api/docs`

**UI** ingest panel (file path input card + paste JSON) · flake heatmap (suite × week) · worst-tests leaderboard · test timeline drawer · quarantine board (active/expired) · owner report · policy editor · export · history.

**Fixture** `fixtures/demo-ci/` — 48 synthetic CI run files across 3 suites with planted alternating flakes, one chronic failure, retry storms, a CODEOWNERS file; golden counts verified by `demo`.

---

## 10. BackfillKit (3110) — resumable, chunked, observable backfills

**Engine** (file-backed dataset = honest stand-in for a DB cursor; documented as such)
- **Definition**: `*.backfill.json` — source dataset, output path, batch key, batchSize, throttle rows/sec, transform op (normalize-email, parse-timestamp, slugify, custom-throw), invariant checks.
- **Planner**: batches, ETA from throttle, throttle plan card.
- **Dry-run**: sample N batches → before/after row diffs + invariant validation, zero writes.
- **Checkpointed runner**: `data/backfills/<runId>/ledger.json` — completed batch ids; `resume` continues exactly where it stopped (verifiable "0 batches re-written"); pause/cancel; destructive `run` requires `--i-am-sure` and warns without a prior dry-run.
- **Rules**: B001 transform error rows, B002 invariant violation, B003 stale checkpoint, B004 unsafe throttle, B005 no dry-run before run.

**CLI** `plan <def>` · `dry-run <def> --samples 20` · `run <def> --i-am-sure` · `status [runId]` · `resume <runId>` · `pause <runId>` · `cancel <runId>` · `verify <runId>` · `demo`

**HTTP API** `GET /api/health` · `GET /api/plan?def=` · `POST /api/dry-run` · `POST /api/run` · `GET /api/runs` · `GET /api/runs/:id` · `POST /api/runs/:id/pause|resume|cancel` · `POST /api/verify` · `GET /api/history` · `GET /api/export?format=json|md|csv` · `GET /api/docs`

**UI** definition input card (path) · plan card · sample diff viewer (before/after) · live run dashboard (throughput sparkline, ETA, current batch, errors with retry counts) · pause/resume/cancel controls · verification report · export · history.

**Fixture** `fixtures/demo-dataset/` — `users.jsonl` (4,000 rows, dirty emails/timestamps), good + intentionally-broken backfill definitions; golden counts verified by `demo` (including crash/resume proof).

---

## 11. SocketProof (3111) — record, replay & chaos-test WebSocket contracts

**Engine** (speaks JSON event envelopes `{event, data, ackId?}` over `ws`)
- **Recorder**: connect to any `ws://` target (or the bundled fixture server) → capture every frame with direction + timing → replayable trace JSON.
- **Schema inference**: per event name infer leaf types / arrays / object keys / nullability → contract JSON (the editable spec).
- **Contract assertion**: replay recorded sends against a live target; validate inbound payloads against the contract; flag unknown events, schema violations, missing acks, ack timeouts.
- **Chaos injection**: profiles `dupes | disconnects | reorder | slow | flood | all` — duplicate deliveries, random disconnect+reconnect, reordering, delays, bursts; assert server coherence afterwards.
- **Scenario runner**: JSON scenario specs — `send / expect / disconnect / reconnect / waitFor / assertBacklog` steps with per-step timeouts (catches the planted backlog bug).
- **Trace diff**: two traces → events added/removed, payload shape drift.

**CLI** `record --url <ws> --seconds 10 --out` · `infer --trace` · `check --trace --url --contract` · `chaos --trace --url --profile all` · `scenarios --dir` · `diff a.json b.json` · `demo`

**HTTP API** `GET /api/health` · `GET /api/report` · `POST /api/record {url|demo, seconds}` · `POST /api/infer {trace}` · `POST /api/check {url|demo, trace}` · `POST /api/chaos {url|demo, profile}` · `POST /api/scenarios {dir|demo}` · `POST /api/diff {a,b}` · `GET /api/traces` · `GET /api/history` · `GET /api/export?format=json|md` · `GET /api/docs`

**UI** target input card (ws URL or demo) · recording console (live event stream) · trace explorer timeline · inferred contract viewer · chaos runner with pass/fail cards · scenario results with step timeline · trace diff viewer · export · history.

**Fixture** `fixtures/chat-server/` — `ws` chat server (join, message, reconnect backlog via `since` cursor) with a **planted bug**: the backlog skips messages sent in the disconnect window under duplicate delivery; plus `scenarios/*.json` and a golden `demo` that records → infers → chaos-replays and proves it catches the bug.

---

## 12. MigrationRehearsal (3114) — rehearse migrations before prod feels them

**Engine** (static rehearsal: parses migration files + a prod-shape stats manifest; no Docker needed — documented honestly as a static rehearsal simulator)
- **Parsers**: plain SQL step files (`001_*.sql` + optional `001_*.down.sql`), Prisma-style `migrations/<ts>_<name>/migration.sql`, Knex `up/down` JS (regex-level `createIndex/alterTable/dropColumn` extraction).
- **Stats manifest**: `tables.json` — row counts + avg row size per table, with `--scale` support (0.2 = 20% dataset).
- **Dangerous-op rules** (each proven by the fixture): M001 non-concurrent `CREATE INDEX` on a big table, M002 column type narrowing, M003 `NOT NULL` without `DEFAULT` on a big table, M004 destructive `DROP COLUMN/TABLE` blast radius, M005 lock-heavy `ALTER` (ADD FK without NOT VALID / change type), M006 missing down migration, M007 DDL wrapped in a long multi-statement transaction, M008 table missing from stats manifest (unknown blast radius).
- **Estimation**: per-step estimated duration (rows × op-cost model) + lock-window estimate + blocking analysis ("blocks writes to `orders` ≈ N min at prod scale").
- **Rollback rehearsal**: verify each step's down-migration exists and plausibly undoes the up ops.
- **Gate**: `--max-lock-seconds 30` → exit 1 when any step's lock estimate exceeds the budget.

**CLI** `snapshot [dir] --scale 1` · `rehearse [dir]` · `report [dir]` · `gate [dir] --max-lock-sec 30` · `demo`

**HTTP API** `GET /api/health` · `GET /api/report` · `POST /api/rehearse {path}` · `POST /api/reset` · `GET /api/gate?maxLockSec=30` · `GET /api/timeline` · `GET /api/history` · `GET /api/export?format=json|md|csv` · `GET /api/docs`

**UI** migrations-dir input card · step timeline with lock bands (showpiece) · risk cards per step · downtime estimate banner · gate verdict view · export · history.

**Fixture** `fixtures/demo-db/` — 6-step migration set with planted non-concurrent index on the biggest table, a narrowing ALTER, a NOT NULL without default, and one missing down-migration; `tables.json` manifest; golden counts verified by `demo`.

---

## Integration checklist (done centrally after the four builds — touches nothing else)

1. `src/app/page.tsx` — **additive only**, mirroring the batch-2 diff pattern: 4 Lucide icon imports, extend `ToolId`, 4 `TOOLS` entries (accents: flakeguard=orange, backfillkit=green, socketproof=pink, migrationrehearsal=red (port 3114 — 3112/3113 belong to the PageProof/RaceBench fixtures)), 4 `INITIAL_STATUSES` entries; update the one hero count line and extend the footer tool-name list so the copy stays truthful. No layout/style/behavior changes.
2. `src/app/api/health/route.ts` — add `"3109"…"3111" + "3114"` to `ALLOWED_PORTS`.
3. `mini-services/` — symlinks `ln -sfn ../devtools/<tool> <tool>` ×4 → auto-boot on every sandbox reboot.
4. `devtools/start-all.sh` / `stop-all.sh` — extend the tool loops to the 4 new folders.
5. `devtools/README.md` — add 4 rows to the tools table; fix the "all 4 servers" copy.
6. Verify: `bun run lint`, all 12 `/api/health` green on both origins, Agent-Browser pass on hub + each new UI, sticky footer intact.

## Explicitly untouched

The existing 8 tool folders, the hub design/layout/styles, gateway config, and every
existing route/behavior. Strictly additive work only.
