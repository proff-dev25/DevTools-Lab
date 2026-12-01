# BackfillKit

> **"The 40-million-row UPDATE nobody taught you to run safely."**
> Plan a data backfill as batches, dry-run it with before/after row diffs, run it
> checkpointed and throttled so a crash resumes with **zero re-written batches**, watch
> live progress, and verify invariants after.

Part of the **DevTools Lab** by Anik Paul — one engine, two surfaces (CLI ⇄ UI in full
parity), planted-bug fixtures as the test suite.

Current release: **v0.2.0** — adds **Compare** (side-by-side run ledgers: throughput
from `stats.samples`, B − A deltas, `doneBatchIds` batch-set diff).

## Quickstart

```bash
bun install
bun run demo          # golden gate: plan → dry-run → crash-sim → resume → verify → explode-demo (exit 1 on mismatch)
bun run dev           # workspace UI + HTTP API on http://localhost:3110
bun run cli -- plan normalize-emails
bun run cli -- dry-run normalize-emails --samples 20
bun run cli -- run normalize-emails --i-am-sure
bun run cli -- status
bun run cli -- verify <runId>
bun run cli -- compare <runIdA> <runIdB>   # side-by-side two runs (throughput, rework, batch sets)
bun run typecheck
```

Exit codes: `0` ok · `1` failed run / verify failure · `2` usage error.

## What it does

1. **Plan** — batches, ETA from the throttle, invariant checks, warnings (unsafe
   throttle, stale checkpoints) — before anything is written.
2. **Dry-run** — sample N batches, show before/after row diffs, validate invariants,
   **zero writes**.
3. **Run (checkpointed)** — every completed batch is recorded in a durable ledger
   (`data/backfills/<runId>/ledger.json`); crash mid-run → `resume` continues exactly
   where it stopped (`skipped N completed batches` is printed — the zero-rework proof).
   Throttled to rows/sec; pause/cancel supported.
4. **Verify** — recompute ALL invariants across the full output dataset + row-count diff.
5. **Compare** — put any two runs side by side: ledger stats, sample-derived avg/peak
   throughput, B − A deltas and the `doneBatchIds` batch-set diff (`compare <a> <b>`,
   `GET /api/compare`, or the Compare tab) — read-only, with an honest comparability note.
6. **Destructive guard** — `run` requires `--i-am-sure`; skipping the dry-run earns a
   warning finding (B005) and the flag must be passed deliberately.

Definitions are declarative JSON (`*.backfill.json`): source dataset, batch key/size,
throttle, a **built-in deterministic transform** (`normalize-email`, `parse-timestamp`,
`slugify-title`, `explode-bad`), and invariant checks. The MVP's stores are file-backed
datasets standing in for DB cursors — the batch/checkpoint/throttle/verify mechanics are
1:1 with a real table backfill (documented honestly in the docs).

## Golden numbers (bundled fixture — verified by `bun run demo`)

The headline “40-million-row UPDATE” names the *class* of production problem; the MVP
stores are **JSONL files**, not SQL tables. The bundled fixture is **4,000 rows** —
the mechanics (batching, checkpoint, throttle, verify) mirror a real table backfill;
only the I/O layer is file-backed (see `docs/DOCS.md`).

`npm run demo` exercises **B001** (explode transform errors), **B002** (via explode
invariants), and **B005** (dry-run marker gate on run) — not **B003** (stale checkpoint;
mutate the source after a partial run) or **B004** (unsafe throttle; raise
`throttleRowsPerSec` above 5,000 in a def).

| Check | Value |
|---|---|
| source rows | **4,000** (`fixtures/demo-dataset/users.jsonl`) |
| batches (size 250) | **16** |
| plan warnings | **0** |
| dry-run (20 samples) | 16 sample batches · **250 changed rows** |
| crash-sim (`--stop-after-batches 5`) | paused after 5 batches / 1,250 rows |
| resume | **skipped exactly 5 completed batches** |
| good run | completed · 4,000 rows · `INV-EMAIL-FORMAT ✓ INV-COUNT ✓` |
| `explode-bad` planted failure | failed batches **[9, 19, 29, 39]** (rows 997/1994/2991/3988) |
| `resume --retry-failed` | re-fails the **same** deterministic batches |

## Rules catalog

| Code | Severity | Catches |
|---|---|---|
| B001 | high | transform error rows (row-level failures with batch/row ids) |
| B002 | critical | invariant violation (dry-run or verify) |
| B003 | medium | stale checkpoint — ledger predates the current source fingerprint |
| B004 | high | unsafe throttle (> 5,000 rows/sec default) |
| B005 | medium | run without a prior dry-run for the same definition |

## HTTP API (same engine as the CLI)

`GET /api/health` · `GET /api/report` · `GET /api/plan?def=` · `POST /api/dry-run {def, samples?}` ·
`POST /api/run {def, iAmSure, stopAfterBatches?}` · `GET /api/runs` · `GET /api/runs/:id` ·
`POST /api/runs/:id/pause|resume|cancel` · `POST /api/verify {runId}` · `GET /api/compare?a=<runIdA>&b=<runIdB>` ·
`POST /api/reset` · `GET /api/history` · `GET /api/export?format=json|md|csv` · `GET /api/docs`

The server hosts runs in-process with the **same runner code path the CLI uses** — the
UI's live dashboard (progress bar, throughput sparkline, ETA, errors-with-retries,
pause/resume/cancel) is parity by construction, not a second engine.

## Architecture

```
src/engine/   pure deterministic core (planner, transforms, runner, ledger, verifier, rules)
src/cli/      thin Commander wrapper (exit codes 0/1/2)
src/server/   Express: serves the engine over HTTP + hosts in-process runs
src/ui/       vanilla HTML/CSS/JS dashboard (no frameworks, no build step, no CDNs)
fixtures/     4,000-row dirty dataset + good/broken backfill definitions (the test corpus)
docs/         DOCS.md — full reference rendered inside the app's Docs tab
```

- **PATH RULE** — every path anchors to `import.meta.url`, never `process.cwd()`.
- **Determinism** — committed dataset + built-in transforms ⇒ byte-stable `demo`.
- **Zero-rework resume** — the core guarantee, proven twice in every `demo` run.

## License

MIT © Anik Paul
