# DevTools Lab — Batch-3 v0.2.0 Feature Plan
### FlakeGuard · BackfillKit · SocketProof · MigrationRehearsal

**Scope:** additive feature release for the 4 newest tools only (ports 3109 / 3110 / 3111 / 3114).
**Explicitly untouched:** the hub (`/home/z/my-project/src/app`), the 8 older tools (EnvLedger 3101, PageProof 3102, QueueLens 3103, RaceBench 3104, CronAtlas 3105, FlagScope 3106, ErrorAtlas 3107, TimeCop 3108), all mini-service symlinks, the Caddyfile, and every existing rule / fixture / golden constant / route / command inside the 4 tools below.

---

## 1. Codebase analysis (what already exists)

All four share the same architecture: Express server (`h()` error wrapper, `no-store`, JSON 404 hint), Commander CLI, vanilla-JS UI with lazy-loaded cached tabs, `XTransformPort` query marker on every API call + UI sub-resource, dependency-free docs renderer, and these pro features already shipped in v0.1.0:

| Tool | Port | Rules | Existing pro features |
|---|---|---|---|
| FlakeGuard | 3109 | F001–F006 | ingest path/paste + auto-quarantine, heatmap, owners rollup, policy API, history ×8, export JSON+MD+CSV, CLI gate (exit 1) |
| BackfillKit | 3110 | B001–B005 | plan → dry-run → checkpointed run (pause/resume/cancel) → verify, throughput samples, history ×8, export JSON+MD+CSV |
| SocketProof | 3111 | finding catalog | record/infer/check/chaos/scenarios/diff, traces store, history ×8, export JSON+MD |
| MigrationRehearsal | 3114 | M001–M00x | static rehearsal, timeline, downtime-budget gate, history ×8, export JSON+MD+CSV |

### Gaps identified (v0.1 → v0.2 opportunity)

1. **FlakeGuard** — the CI gate exists only in the CLI (no API, no UI). Scores are a single point-in-time number: nothing shows whether a test is *getting worse*, and the real cost of flake (wasted retries/failures in CI time) is never estimated.
2. **BackfillKit** — every run records a throughput sparkline in its ledger, but there is no way to **compare two runs** (different batch sizes, retries, crash-resume behaviour) side by side.
3. **SocketProof** — contracts are re-inferred per check but never **promoted to a golden baseline**, so contract drift over time is invisible. Recorded traces can't be turned into a standalone replay script. Export lacks CSV.
4. **MigrationRehearsal** — one rehearsal runs at one volume: nobody can see **at which production scale the write-lock budget breaks**. And risky steps get findings without a concrete **online/zero-downtime recipe** to execute instead.

---

## 2. Feature set per tool (all additive)

### 2.1 FlakeGuard (3109) — Trends, CI-gate parity & flake-cost estimate
- **Engine** — new `src/engine/trends.ts`:
  - `GET /api/trends` → `{ meta, weeks: [{ week, runs, failures, problemTests, newProblemTests, resolvedProblemTests }], topOffenders: [{ testKey, owner, score, state, series: [{ week, runs, fails, flips }] }], regressions: [{ testKey, owner, priorScore, recentScore, delta, runsRecent, runsPrior }], waste: { retriedWasteMs, failedWasteMs, totalMs, human, note } }`
    - Weekly buckets reuse the heatmap's ISO-week keys. Regressions compare the real scorer output on the last-14-days window vs the prior 14 days (score from `computeMetrics` on windowed occurrences). Waste = Σ(retries × durationMs) + Σ(failed × durationMs) — documented as an estimate.
  - `GET /api/gate?max-score=N` → the CLI `gate` verdict as JSON (failing tests above max score + expired quarantines) — completes CLI ⇄ UI ⇄ API parity.
- **CLI** — `flakeguard trends [--json]`: weekly table, top-offender sparklines (▁▂▃▄▅▆▇█), regression table, waste line.
- **UI** — new **Trends** tab (stat cards, weekly bars, offender sparklines, regression table) + a **CI gate verdict card** on the Policy tab (max-score input + Run gate).

### 2.2 BackfillKit (3110) — Run comparison
- **Engine** — new `src/engine/compare.ts`:
  - `GET /api/compare?a=<runId>&b=<runId>` → side-by-side ledger comparison: def/transform/source, status, rows/batches done, errors, failed batches, skippedCompleted (zero-rework counter), duration, avg + peak throughput from the samples; batch-set diff (shared / only-in-A / only-in-B) — the two runs' checkpoint sets.
- **CLI** — `backfillkit compare <a> <b> [--json]`: side-by-side table + deltas.
- **UI** — new **Compare** tab: two run dropdowns + Compare button + side-by-side table + delta chips + batch-set summary.

### 2.3 SocketProof (3111) — Golden contracts, replay codegen & CSV
- **Engine** — new `src/engine/goldenbase.ts` + `src/engine/replay.ts` (+ additive G001/G002/G003 catalog entries):
  - `GET /api/golden` · `POST /api/golden/promote {trace}` · `POST /api/golden/check {url|demo, seconds?}`
    - Promote = infer the contract from a stored trace and persist it to `data/golden.json`. Check = record a **fresh** session against a live target (or the demo fixture) and diff its contract against the golden: G001 missing event (critical), G002 unexpected new event (medium), G003 schema drift (high).
  - `GET /api/replay/:name` → a standalone, dependency-free-for-SocketProof **Node replay script** (generated text; the generated script uses `ws` in *the user's own* project) that replays a recorded trace's OUT frames with the recorded pacing and logs IN frames.
  - `GET /api/export?format=csv` → last-verdict findings CSV (JSON/MD behaviour unchanged).
- **CLI** — `socketproof golden promote|show|check` (check exits 1 on drift, like `check`) · `socketproof replay <trace> [--out <file>]`.
- **UI** — new **Golden** tab: status card, promote-from-trace card, check-against-target card (verdict + drift table), replay-script viewer with ⧉ Copy; ⬇ CSV joins the export toolbar.

### 2.4 MigrationRehearsal (3114) — Scaling sensitivity & zero-downtime playbook
- **Engine** — new `src/engine/sensitivity.ts` + `src/engine/osc.ts`:
  - `POST /api/sensitivity { path?, volumes?, budget? }` → re-runs the existing rehearsal at several volumes (default 20 / 50 / 100 %): per-step lock-window matrix across volumes, per-volume totals, first volume where a step's estimated lock window exceeds the budget (**scaling cliff**). Honest notes: estimates only, cost model is linear in rows.
  - `GET /api/osc` → deterministic **online-schema-change playbook** for every risky step in the current target: index builds → `CREATE INDEX CONCURRENTLY` / `ALGORITHM=INPLACE, LOCK=NONE` / gh-ost & pt-osc; type changes → expand-and-contract; NOT NULL → `CHECK NOT VALID → VALIDATE`; FK → `NOT VALID → VALIDATE`; transactional DDL → split. Recipes are templates to validate on staging.
- **CLI** — `migrationrehearsal sensitivity [dir] --volumes 20,50,100 [--budget <sec>]` · `migrationrehearsal osc [dir] [--out <file>]`.
- **UI** — new **Sensitivity** tab: volume chips + budget input + stat cards + per-step lock matrix with cliff badges + the OSC playbook viewer with ⧉ Copy.

---

## 3. Cross-cutting additions (all four tools)

- New routes registered **before** the `/api` 404 handler; every hint string extended.
- Version bump `0.1.0 → 0.2.0` (package.json + engine VERSION constants + static UI badge/footer strings).
- `docs/DOCS.md`: CLI reference rows, HTTP API rows, Web UI guide paragraphs, CLI⇄UI parity rows, and a closing **“What's new in v0.2.0”** section per tool. `README.md`: features + CLI table rows.
- No new runtime dependencies, no build step, no test framework, no CDNs.

## 4. Non-goals (won't change)

- No changes to existing rules, scoring, cost model, fixtures, or golden constants — every tool's `demo` golden must stay green.
- No disk-persistence changes (history stays in-memory; the only new persisted file is SocketProof's `data/golden.json`, which is the feature).
- Zero changes to the hub, the first 8 tools, mini-services, or the gateway.

## 5. Verification plan

1. Per tool: run the CLI demo (golden verification) + every new CLI command.
2. `curl` every new endpoint on 127.0.0.1:3109/3110/3111/3114 (tsx watch hot-reloads — no restarts).
3. Browser walkthrough of each new UI tab (Trends / Compare / Golden / Sensitivity) through the hub's embedded viewer.
4. Confirm the other 8 tools + hub still healthy; check `dev.log`.
