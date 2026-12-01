# BackfillKit — the 40-million-row UPDATE nobody taught you to run safely

> Plans a data backfill as batches, dry-runs it with before/after diffs, runs it checkpointed and throttled so a crash resumes with **zero re-written batches**, shows live progress, and verifies invariants after — from one CLI and one web UI with full parity.

## 1. What is BackfillKit?

BackfillKit is a standalone **data-backfill safety kit**. You point it at a *backfill definition* (`*.backfill.json`) describing a source dataset, a transform, a batch size, a throttle and a list of invariants. It then walks you through the only sane lifecycle for a mass mutation:

```
plan → dry-run → run (checkpointed + throttled) → verify
```

- **plan** — batches, ETA, invariants, and plan-time warnings (stale checkpoints, unsafe throttle)
- **dry-run** — the transform applied to evenly-spaced sample batches *in memory*, with per-batch before/after row diffs and invariants evaluated on the sampled output — **zero writes**
- **run** — a checkpointed runner: one shard file + one fsync'd ledger write per batch, so a crash at any point resumes by *skipping* every completed batch; throttled to `throttleRowsPerSec`; `--stop-after-batches` is the crash-simulation lever
- **verify** — recomputes **all** invariants over the **full** output, diffs the row count against the source, and re-diffs sample batches against a fresh transform of their source rows

It ships as a CLI (`backfillkit plan | dry-run | run | status | resume | pause | cancel | verify | compare | demo`) and a small Express web UI with live progress. No test framework, no build step, no eval — transforms are built-in named ops, never user code.

## 2. The problem

The 40-million-row UPDATE always starts the same way: someone runs it at 5pm on a Friday, it dies at row 12,000,000 — and nobody knows which rows were already touched. Rerunning it re-mutates everything. The classic failure modes:

| Failure mode | Typical symptom |
| --- | --- |
| No dry-run | The first time the transform touches real rows is also the first time it can destroy them |
| No batching | One giant statement holds locks for hours; replication lag explodes |
| No checkpoint | Crash at 60% → either restart from zero (re-writing already-done rows) or guess what was done |
| No throttle | The backfill starves production traffic (lock contention, pool exhaustion) |
| No invariants | Nobody notices the transform silently wrote garbage until long after |
| No verification | "I *think* it worked" is not a deployment strategy |

Code review catches none of this reliably, because the danger is not the code — it's the *execution plan*. BackfillKit makes the plan explicit, rehearsed, interruptible and provable.

## 3. The model — honest about what stands in for a database

> **Honesty note:** the MVP's "table" is a **file-backed dataset** (JSONL, one JSON row per line, or a `.json` array) standing in for a DB cursor. The batching, checkpointing, throttling, resume and verification machinery is exactly what a real backfill runs; only the I/O layer is a file. Never point `source` and `output` at production anything — the tool reads `source` and writes `output` under the package's `data/` tree by convention, and `POST /api/reset` wipes `data/` (never `fixtures/`).

Row shape:

```json
{ "id": 1, "name": "Blake Baker", "email": "blake.baker1@example.com", "createdAt": "2024-02-02T01:07:13Z", "title": "Meeting notes 1", "plan": "pro" }
```

Backfill definition (`*.backfill.json`), paths relative to the package root:

```json
{
  "name": "normalize-emails",
  "description": "trim + lowercase user emails",
  "source": "fixtures/demo-dataset/users.jsonl",
  "output": "data/out/normalize-emails/users.jsonl",
  "batchKey": "id",
  "batchSize": 250,
  "throttleRowsPerSec": 2000,
  "transform": "normalize-email",
  "invariants": [
    { "id": "INV-EMAIL-FORMAT", "check": "every row's email matches /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/ on output" },
    { "id": "INV-COUNT", "check": "output row count equals source row count" }
  ]
}
```

### Built-in transforms (engine/transforms.ts — deterministic, no eval)

| Transform | What it does |
| --- | --- |
| `normalize-email` | trims + lowercases `email` (cures padding and mixed-case dirt) |
| `parse-timestamp` | normalizes `createdAt` (ISO / `MM/DD/YYYY` / epoch-ms / `YYYY-MM-DD HH:MM:SS`) to an ISO-8601 UTC instant and sets `createdAtIso` — hand-rolled UTC parsing, no timezone-dependent `Date` parsing |
| `slugify-title` | derives a URL-safe `slug` from `title` (lowercase, non-alphanumerics → `-`) |
| `explode-bad` | **the planted fault** — throws on every row whose `id % 997 === 0`; used to demo error handling, `--keep-going` and `resume --retry-failed` |

### Built-in invariants (engine/invariants.ts)

| Invariant id | Checks |
| --- | --- |
| `INV-EMAIL-FORMAT` | every row's `email` matches `/^[^\s@]+@[^\s@]+\.[^\s@]+$/` |
| `INV-COUNT` | output row count equals the source row count (per-scope: samples in dry-run, full output in verify) |
| `INV-CREATEDAT-ISO` | `createdAt` and `createdAtIso` are `YYYY-MM-DDTHH:MM:SSZ` |
| `INV-SLUG-FORMAT` | `slug` matches `/^[a-z0-9]+(-[a-z0-9]+)*$/` |

An invariant id with no built-in checker is reported as **skipped** — loudly, never as a pass.

## 4. How the checkpointed runner works

1. The source is loaded and sorted by `batchKey`; batches are numbered `0..N-1`.
2. **Before** executing a batch, the ledger's `doneBatchIds` decide whether it is skipped — a resumed run logs `resumed: skipped N completed batches` and re-writes **nothing** already done (each batch's transformed rows live in a durable shard file `data/backfills/<runId>/shards/b-XXXXXX.jsonl`).
3. On success the shard is written and the ledger is updated with an **fsync + atomic rename** — a crash at any instant leaves a consistent checkpoint.
4. A transform error records the batch in `failedBatches` (with attempts) and aborts the run → status `failed`, exit 1. With `--keep-going` every failing batch is recorded and the run continues, ending `failed` with the full failed-batch map.
5. Throttle: after each batch the runner sleeps so that `batchRows / throttleRowsPerSec` seconds have elapsed in total.
6. `--stop-after-batches <n>` pauses after *n* completed batches — the crash-simulation lever. `resume` then skips exactly those *n* batches: the zero-rework proof.
7. On completion all shards are concatenated into the def's `output` file, and `status` becomes `completed` — only then is `verify` meaningful.
8. `pause` / `cancel` set flags **checked between batches**. The server runner also keeps an in-memory flag; the CLI writes the flag into the ledger file so a pause from another process is honored (honestly documented: the flag is only *checked* between batches, and a ledger whose runner died can be force-cancelled with `cancel --force`).

The ledger (`data/backfills/<runId>/ledger.json`) is the checkpoint of record — the CLI `status`, the Runs tab and `GET /api/runs/:id` all read the same file the runner writes.

## 5. Architecture

```
backfillkit/
├── bin/backfillkit.mjs         # node launcher (tsx register → CLI)
├── src/
│   ├── cli/index.ts            # Commander CLI: plan / dry-run / run / status / resume / pause / cancel / verify / demo
│   ├── server/index.ts         # Express: /api/* + static UI (default port 3110)
│   ├── ui/                     # vanilla SPA: index.html, styles.css, app.js
│   ├── md.ts                   # dependency-free Markdown → HTML (Docs tab)
│   └── engine/
│       ├── types.ts            # shared contracts (Row, BackfillDef, Ledger, Finding…)
│       ├── dataset.ts          # def + dataset loading, sha256 fingerprint, batching
│       ├── transforms.ts       # built-in named transforms (no eval, ever)
│       ├── invariants.ts       # built-in invariant checkers
│       ├── rules.ts            # B001–B005 with stable ids
│       ├── planner.ts          # plan cards + B003/B004
│       ├── diff.ts             # field-level before/after diffs + sample selection
│       ├── dryrun.ts           # in-memory sampled dry-run
│       ├── runner.ts           # checkpointed/throttled runner + ledger + pause/cancel
│       ├── verifier.ts         # full-output invariant verify + row-count diff + re-diff
│       ├── registry.ts         # defs + runs registry (server main data)
│       ├── reporter.ts         # version, ANSI tables, Markdown/CSV export
│       └── compare.ts          # side-by-side run comparison (throughput, deltas, batch sets)
├── fixtures/demo-dataset/      # 4,000 deterministic rows + 4 defs (see its README)
└── docs/DOCS.md                # this file
```

Data flow:

```
 *.backfill.json ──▶ dataset.ts (load def + rows, sha256 fingerprint)
                      │
                      ▼
      planner ─▶ plan card (+ B003 stale checkpoint, B004 unsafe throttle)
      dryrun  ─▶ sample batches ▸ transforms ▸ diff.ts before/after ▸ invariants (sample scope)
      runner  ─▶ batch loop: skip done ▸ transform ▸ shard write ▸ fsync ledger ▸ throttle
                      │ (pause/cancel flags checked between batches)
                      ▼
      verifier ─▶ invariants (FULL output) + row-count diff + sample re-diff ─▶ B002 on any failure
                      │
        ┌─────────────┴──────────────┐
        ▼                            ▼
  CLI (tables / JSON)         Express server → web UI (live progress)
```

## 6. Quickstart (30 seconds)

```bash
bun install
bun run demo                                       # golden gate — exit 1 on mismatch
bun run cli -- plan normalize-emails               # the plan card
bun run cli -- dry-run normalize-emails --samples 20
bun run cli -- run normalize-emails --i-am-sure    # refuses without a dry-run marker (B005)
bun run cli -- status                              # every ledger
PORT=3110 bun src/server/index.ts                  # web UI → http://localhost:3110
```

The bundled fixture is deterministic: **4,000 rows · 16 batches @ 250 · 250 dirty emails · 4 planted fault rows**.

## 7. CLI reference

| Command | Flags | What it does | Exit codes |
| --- | --- | --- | --- |
| `backfillkit plan <def>` | — | Batch plan card: rows, batches × size, ETA at throttle, invariant ids, B003/B004 warnings | 0, 2 |
| `backfillkit dry-run <def>` | `--samples <n>` (default 20), `--json` | Evenly-spaced sample batches transformed in memory; before/after diffs; invariants on samples; writes the B005 marker. Exit 1 if any critical/high finding (B001 transform errors, B002 invariant violation) | 0, 1, 2 |
| `backfillkit run <def>` | `--i-am-sure` (required), `--stop-after-batches <n>`, `--keep-going` | The checkpointed run. Refuses without `--i-am-sure` (exit 2) and without a prior dry-run marker (B005 → exit 1) | 0, 1, 2 |
| `backfillkit status [runId]` | — | All ledgers as a table, or one run's full ledger detail | 0, 2 |
| `backfillkit resume <runId>` | `--retry-failed`, `--keep-going` | Continue a paused/failed run; logs `resumed: skipped N completed batches`; refuses stale checkpoints (B003) | 0, 1, 2 |
| `backfillkit pause <runId>` | — | Mark for pause — the runner checks the flag between batches (cross-process via the ledger file) | 0, 2 |
| `backfillkit cancel <runId>` | `--force` | Mark for cancellation; `--force` marks the ledger cancelled immediately (dead runner) | 0, 2 |
| `backfillkit verify <runId>` | — | All invariants over the FULL output + row-count diff + sample re-diff; exit 1 on failure; completed runs only | 0, 1, 2 |
| `backfillkit compare <a> <b>` | `--json` | Side-by-side two runs: def, transform, source, status, progress %, rows, batches done/total, failed batches, errors, skipped-completed, duration, avg/peak throughput (from ledger samples), B − A deltas and the `doneBatchIds` set diff. Informational — reads two ledgers, writes nothing | 0, 2 |
| `backfillkit demo` | — | plan → dry-run → crash-sim(5) → resume → verify → explode-demo with golden checks; exit 1 on golden mismatch | 0, 1 |

Exit codes: **0** ok · **1** failed run / verify failure / dry-run gate / demo golden mismatch · **2** usage error (bad def, bad runId, missing `--i-am-sure`, bad flag).

Paths: all tool-owned paths resolve via `import.meta.url` (never `process.cwd()`); relative arguments resolve against the BackfillKit package directory.

## 8. HTTP API (default port 3110)

| Method | Path | Response |
| --- | --- | --- |
| GET | `/api/health` | `{ok: true, name: "backfillkit", version, uptimeSec, activeRuns, completedRuns, hostedRuns, bootRuns}` |
| GET | `/api/report` | Registry: `{meta, defs: PlanResult[], runs: RunSummary[], stats}` — the UI's main data |
| GET | `/api/plan?def=<name-or-path>` | Plan card JSON |
| POST | `/api/dry-run` | `{def, samples?}` → `DryRunResult` (diffs + findings, zero writes; writes the B005 marker) |
| POST | `/api/run` | `{def, iAmSure: true, stopAfterBatches?, keepGoing?}` → `202` + `LedgerView` — starts the **in-process** runner (the same `executeRun` the CLI uses — parity by construction). 400 without `iAmSure` or without the dry-run marker (B005); 409 if the def already has a running run |
| GET | `/api/runs` | `{runs: RunSummary[]}` |
| GET | `/api/runs/:id` | `LedgerView` — ledger + derived live progress (UI polls this every 1s while active) |
| POST | `/api/runs/:id/pause` | Flag honored between batches (in-process + ledger-file flag); a stale non-hosted running ledger is paused directly |
| POST | `/api/runs/:id/resume` | `{retryFailed?}` → `202` + `LedgerView` — continues the run in-process |
| POST | `/api/runs/:id/cancel` | `{force?}` — flag for hosted/CLI runs; direct cancel for stale ledgers |
| POST | `/api/verify` | `{runId}` → `VerifyReport` (invariants over FULL output + row-count diff + sample re-diff) |
| GET | `/api/compare?a=<runId>&b=<runId>` | `CompareResult` — side-by-side ledger stats + deltas (B − A) + batch-set diff (`doneBatchIds`: shared / only-in-A / only-in-B, sample ids capped at 8). Read-only (no history); missing params or unknown runId → 400 |
| POST | `/api/reset` | Wipe `data/backfills` + `data/out` (never touches fixtures) + clears history |
| GET | `/api/history` | Last 8 actions, newest first (`{entries: [{id, at, action, target, summary}]}`) |
| GET | `/api/export?format=json\|md\|csv` | Download the registry report as an attachment |
| GET | `/api/docs` | `{markdown, html}` — this document rendered |
| GET | `/` | The web UI (`__XT_PORT__` placeholder replaced with the real port) |
| * | unknown `/api/*` | JSON 404 with a hint |

HTML and API responses carry `Cache-Control: no-store`. The port comes from `process.env.PORT` and defaults to 3110.

## 9. Web UI guide

Seven tabs, vanilla JS, no build step, no CDN:

- **Dashboard** — the definition input card (text input resolving like the CLI + bundled-def quick chips + **Plan** and **Dry-run** buttons with a samples selector), the plan card (stat cards for rows / batches × size / ETA / warnings, a throttle bar with the 5,000 rows/s unsafe line, invariant chips, source sha256), plan warnings, the **dry-run diff viewer** (per-batch cards with before → after field changes, red/green highlights, transform errors marked) and sample-scope invariants. `⬇ JSON / ⬇ MD / ⬇ CSV` export buttons.
- **Run** — start controls (definition, the **i-am-sure checkbox that keeps Start disabled until checked**, stop-after-batches for the crash simulation, keep-going) and **live progress**: status chip + message, progress bar, rows done/total, batches, current batch, measured throughput, ETA, skipped-completed counter, an inline-SVG throughput sparkline fed by `stats.samples`, the errors-with-retries table, and Pause / Resume / Retry-failed / Cancel. The tab polls `GET /api/runs/:id` every second while the run is active and auto-adopts a running run (survives a page reload).
- **Runs** — every ledger on disk as a table (status chips, skipped-completed counts, failed batches, errors) with a full ledger detail on click.
- **Verify** — run selector + the verify report: pass/fail banner, row-count cards, per-invariant pass/fail rows, the sample re-diff summary, and B002 findings.
- **Compare** — pick any two runs from the dropdowns (labeled `runId · defName · status`) and press **Compare**: a side-by-side table (metric | A | B | Δ for rows done, batches done, errors, skipped-completed, duration, avg/peak throughput and progress; Δ = B − A), the `doneBatchIds` batch-set summary (shared / only-in-A / only-in-B with sample ids capped at 8), plus the same-def / same-source flags and the honesty note. Errors surface as toasts with the server's message.
- **History** — the last 8 server actions (plan, dry-run, run, pause/resume/cancel, verify, reset).
- **Docs** — `docs/DOCS.md`, rendered server-side by the dependency-free Markdown renderer.

Tab data is lazy-loaded on first open and cached; skeletons show while loading; toasts confirm actions; if the API is unreachable you get `⚠ API unreachable — is the BackfillKit server running?`.

## 10. CLI ⇄ UI parity

| Data | CLI surface | UI surface | Same source |
| --- | --- | --- | --- |
| Plan card | `plan` | Dashboard (Plan button) | `planDef()` |
| Dry-run diffs + findings | `dry-run` | Dashboard (Dry-run button) | `dryRun()` |
| Start a run | `run --i-am-sure` | Run tab (i-am-sure checkbox) | `executeRun()` |
| Crash simulation | `run --stop-after-batches n` | Run tab (stop-after-batches input) | `executeRun()` |
| Live progress | `status <runId>` (re-run) | Run tab (1s polling) | ledger on disk |
| Pause / resume / cancel | `pause` / `resume` / `cancel` | Run tab buttons | `requestPause/executeRun/requestCancel` |
| Runs list | `status` | Runs tab | `listLedgers()` |
| Verify | `verify <runId>` | Verify tab | `verifyRun()` |
| Run comparison | `compare <a> <b>` | Compare tab | `compareRuns()` |
| Docs | `docs/DOCS.md` | Docs tab | same file via `/api/docs` |

The server's runner **is** the CLI's runner (`executeRun`) — parity by construction, not by imitation.

## 11. Rules reference

| Code | Severity | Fires when | Stable id |
| --- | --- | --- | --- |
| B001 | high | The transform throws on real rows (dry-run sampling encountered errors) | `B001:<def>:<transform>` |
| B002 | critical | An invariant failed — on sampled output (dry-run) or the full output (verify), including row-count mismatch and sample re-diff mismatches | `B002:<def>:<invariantId>` (`:REDIFF` for re-diff) |
| B003 | medium | A ledger exists for this def whose recorded source sha256 no longer matches the current source — its checkpoints are stale | `B003:<def>` |
| B004 | high | `throttleRowsPerSec` exceeds the 5,000 rows/s safe default | `B004:<def>:<throttle>` |
| B005 | medium | `run` attempted with no prior dry-run for the def (`data/out/<name>/.dryrun-done` missing) | `B005:<def>` |

**Demo path honesty:** `bun run demo` covers B001/B002 (explode-demo) and the B005 dry-run marker flow. It does **not** plant B003 (stale checkpoint) or B004 (unsafe throttle) — exercise those via `plan`/`resume` after mutating `users.jsonl`, or a def with `throttleRowsPerSec` > 5,000.

Severity order: critical > high > medium > low > info. Finding shape mirrors the tool family: `{id, code, severity, title, detail, evidence, fix, docsAnchor}`.

## 12. How it helps developers — three concrete scenarios

### Scenario A — rehearsing the Friday-5pm migration

You inherit "backfill 40M rows: lowercase all emails" (a production-scale story — the MVP reads **JSONL**, not SQL; the bundled golden fixture is **4,000 rows**). Instead of hoping, you write a 12-line def, then:

```bash
backfillkit dry-run normalize-emails --samples 20   # 250 changed rows shown field-by-field, 0 writes
backfillkit run normalize-emails --i-am-sure        # throttled, checkpointed, resumable
backfillkit verify <runId>                          # every invariant recomputed over the full output
```

The dry-run shows a real before → after for padded/mixed-case emails before a single byte is written. If the diff surprises you, nothing happened yet.

### Scenario B — the crash you didn't cause

The box reboots at 60%. Without BackfillKit you'd either rerun everything (double-mutating rows that don't tolerate it) or hand-write a `WHERE processed = false`. Here:

```bash
backfillkit status                       # status paused/failed, 9,600/16,000 batches done
backfillkit resume <runId>               # resumed: skipped 9600 completed batches
```

The `skippedCompleted` counter in the ledger and the Runs tab is the zero-rework audit trail.

### Scenario C — proving the fault you can't reproduce

`explode-demo` is a backfill that *always* fails on rows 997/1994/2991/3988. `run --keep-going` records failed batches `[9,19,29,39]` and finishes everything else; `resume --retry-failed` re-attempts exactly those batches and fails deterministically on the same rows — turning "it crashed somewhere" into four batch ids and four row ids you can actually fix.

## 13. Limitations & roadmap

**Known limitations**

- File-backed dataset stands in for a DB cursor (see §3) — no real SQL is generated or executed.
- Transforms are per-row and single-threaded; "throttle" simulates production pacing rather than load-shedding a real DB.
- The `pause`/`cancel` flags are checked **between batches** — a long batch cannot be interrupted mid-flight, and a CLI runner only sees the flag when it reaches its next between-batch check.
- Concurrency model: one active run per def (409 otherwise); the server and the CLI should not drive the same run simultaneously.
- Invariant semantics are keyed by invariant id — an unknown id is reported as *skipped*, never evaluated.
- `stats.samples` is capped at ~200 points; the sparkline is a downsample, not a metric store.

**Roadmap**

- Real cursor adapters (Postgres `keyset` batches, MongoDB `_id` ranges) behind the same runner.
- Parallel batch workers with a per-worker throttle budget.
- Invariant DSL (row-level expressions) compiled to safe built-ins.
- Per-run metrics history beyond the 200-point sparkline.

## 14. FAQ

**Why is the dry-run mandatory before `run`?** Because the documented flow is plan → dry-run → run, and the boring truth is that most backfill disasters are transform bugs that a 20-batch rehearsal would have caught for free. The B005 finding exists to make skipping it a *decision*, not an accident.

**Is resume really zero re-work?** Yes, per batch: `doneBatchIds` are checked *before* execution, each completed batch's output lives in a shard file, and the ledger is fsync'd + atomically renamed after every batch. The only re-executed batches are ones that never completed.

**What if the source changes mid-story?** The planner raises B003 (stale checkpoint) and the runner *refuses* to resume a ledger whose recorded source sha256 differs from the current file — stale checkpoints would skip batches that no longer cover the same rows.

**Can I use my own transform?** Not by injecting code — that's the whole threat model. Add a named, deterministic op to `engine/transforms.ts` (pure function, no I/O, no clock) and reference it by name.

**Windows?** Yes. All report paths are posix-normalized for stability across platforms.

## 15. Contributing

```bash
bun install
bunx tsc --noEmit                              # typecheck must stay clean
bun run demo                                   # golden gate — exit 1 on mismatch (4000 rows · 16 batches · 250 changed · [9,19,29,39])
```

`fixtures/demo-dataset` is the golden test: it must always produce exactly the GOLDEN numbers above (see `fixtures/demo-dataset/README.md`). If you change the engine, make the fixture agree — and keep the no-build-step, no-test-framework, no-CDN, no-eval philosophy intact. PRs welcome.

## 16. License

MIT © Anik Paul — see `LICENSE`.

## What's new in v0.2.0

**Run comparison** — a new read-only `compare` surface with full CLI ⇄ UI parity puts any two run ledgers side by side:

- **CLI** — `backfillkit compare <a> <b> [--json]`: one padded side-by-side table (def, transform, source, status, progress %, rows done, batches done/total, failed batches, errors, skipped-completed, duration, avg/peak throughput) plus a deltas line and a batch-set line; unknown run id → usage error (exit 2), otherwise exit 0 (informational).
- **HTTP** — `GET /api/compare?a=<runId>&b=<runId>` returns a `CompareResult` (`meta`, `a`, `b`, `deltas`, `batchSet`, `sameDef`, `sameSource`, `note`); missing params or unknown run ids → actionable 400; records no history.
- **Web UI** — a new **Compare** tab: two run dropdowns + a side-by-side table with a Δ column, the batch-set summary and the note.
- **Throughput from samples** — avg is (last − first) `stats.samples` point over Δt; peak is the max instantaneous rate between consecutive points (samples are capped at 200 points by the runner).
- **Batch-set diff** — set difference over `doneBatchIds`: shared / only-in-A / only-in-B with sample ids (capped at 8 each).
- **Honest comparability** — `sameDef` / `sameSource` flags and a one-line `note`; runs against different source snapshots aren't directly comparable when `sameSource` is false.
