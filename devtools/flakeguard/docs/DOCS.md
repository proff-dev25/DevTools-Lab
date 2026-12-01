# FlakeGuard — flaky-test quarantine, scoring & ownership

> **"Flaky tests are silent CI arson. Track the arsonist."**
> FlakeGuard ingests CI test reports, assigns weighted heuristic flakiness scores (0–100,
> time-decayed), auto-quarantines chronic flakes under an editable policy, routes flake
> debt to owners via CODEOWNERS, and gates CI when quarantines expire.

---

## Purpose (why it hurts)

- Flaky tests destroy trust in CI. Teams either retry blindly (masking real races) or
  delete tests (losing coverage). Jest/Vitest/Playwright only offer naive per-run retries.
- Commercial SaaS (BuildPulse, Datadog Test Optimization) solves this for money; the OSS
  TypeScript ecosystem has no proper flake manager combining **cross-run weighted
  heuristic scoring + quarantine policy + ownership routing**.
- Quarantined tests can't hide forever — but without expiry enforcement they rot silently.
  FlakeGuard ages them out and hard-fails.

## How to run

```bash
# workspace UI + HTTP API (default port 3109)
bun install
bun run dev            # http://localhost:3109

# CLI (same engine)
bun run cli -- ingest fixtures/demo-ci/runs     # ingest a dir of reports (auto-detects format)
bun run cli -- score                            # flake leaderboard
bun run cli -- quarantine list                  # active vs expired board
bun run cli -- quarantine apply                 # run the auto-quarantine policy now
bun run cli -- report --owner @payments         # owner-filtered flake report
bun run cli -- gate --max-score 50              # CI gate (exit 1 on violations)
bun run cli -- policy show                      # guardrail policy
bun run cli -- heatmap                          # suite × week text grid
bun run cli -- demo                             # golden verification (exit 1 on mismatch)

# typecheck
bun run typecheck
```

The server pre-ingests the bundled fixture on first boot (48 synthetic CI runs across 3
suites); `POST /api/reset` restores that fixture-only state after your own ingests.

## How it works

```
engine (pure, deterministic)            surfaces (thin wrappers)
┌───────────────────────────────┐       ┌──────────────────────────┐
│ ingest.ts  → adapters         │       │ cli/index.ts  (Commander)│
│ store.ts   → JSONL + snapshot │──run──▶│ server/index.ts (Express)│
│ score.ts   → 0–100 + state    │       │ ui/           (vanilla)  │
│ rules.ts   → F001–F006        │       └──────────────────────────┘
│ owners.ts  → CODEOWNERS       │       every fetch carries
│ heatmap.ts / policy.ts        │       XTransformPort (gateway parity)
└───────────────────────────────┘
```

- **Test identity** (`testKey`) = `"<file> › <name>"`.
- **Ingest adapters** (auto-detected per file): ① canonical FlakeGuard JSON
  `{runId, startedAt, suite, tests:[{file,name,status,durationMs,retries}]}`, ② JUnit XML
  (`<testsuite>`/`<testcase>` with `<failure>`/`<skipped>`), ③ Jest/Vitest `--json`
  (`testResults[].assertionResults[]`). Runs are deduped by `runId`.
- **Store**: append-only JSONL at `data/runs.jsonl` + derived `data/state.json` — survives
  restarts, zero external services.
- **Scoring** (deterministic weighted heuristic, time-decayed, half-life 14 days): flip
  rate (pass↔fail transitions), failure rate, retry rate — combined at `0.5 / 0.3 / 0.2`
  with per-run recency weights `w = 0.5^(ageDays/14)` → **score 0–100** (not a formal
  statistical model).
- **State precedence**: `quarantined` (active ledger entry) > `failing` (weighted failRate
  ≥ 0.9 && runs ≥ minRuns) > `flaky` (score ≥ flakeScoreThreshold, default 25) > `stable`.
- **Policy** (`data/policy.json`, seeded defaults): `flakeScoreThreshold 25`, `minRuns 5`,
  `autoQuarantineScore 60`, `quarantineDays 30`, `retryBudget 2`, `maxFailingRuns 5`.
- **Ownership**: CODEOWNERS parsing (last-match-wins, glob prefixes) → per-owner flake
  reports; unmapped files raise F005.
- **PATH RULE**: every filesystem path anchors to `import.meta.url` — never `process.cwd()`.

## CLI reference

Exit codes: **0** ok · **1** gate failed or demo golden mismatch · **2** usage error.

| Command | Flags | What it does |
|---|---|---|
| `ingest <dir\|file...>` | `--json` | ingest one or more report files/dirs (auto-detects format, dedupes by runId) |
| `score` | `--json` | per-test leaderboard: runs, flips, score, state, owner |
| `quarantine list` | `--json` | the quarantine board (active vs expired) |
| `quarantine apply` | `--json` | apply the auto-quarantine policy now (score ≥ autoQuarantineScore → entry with expiry) |
| `report` | `--owner <@team>` · `--json` | flake report, optionally filtered to one owner |
| `gate` | `--max-score <n>` (default 50) · `--json` | exit 1 if any non-quarantined test scores > max or any quarantine expired |
| `policy show` | — | print the current policy |
| `policy set` | `--flake-score-threshold` `--min-runs` `--auto-quarantine-score` `--quarantine-days` `--retry-budget` `--max-failing-runs` | update policy fields (validated) |
| `heatmap` | `--json` | suite × ISO-week grid of flaky/failing counts |
| `trends` | `--json` | weekly flake buckets (last 8 ISO weeks, zero-filled), top-offender ▁▂▃▄▅▆▇█ sparklines, score regressions (recent 14d vs prior 14d) and a CI-waste estimate |
| `demo` | — | fresh fixture ingest + golden verification (frozen demo clock; exit 1 on mismatch) |

## HTTP API

| Method | Path | Body / query | Response |
|---|---|---|---|
| GET | `/api/health` | — | `{ok, name, version, uptimeSec, runsIngested, testsTracked, activeQuarantines, flaky, worstScore}` |
| GET | `/api/report` | — | full snapshot (tests with scores/states, findings, stats, policy) — the UI's main data |
| POST | `/api/ingest` | `{path}` (server-side dir/file) or `{json:"<raw report>", suite?}` | ingest + new snapshot |
| POST | `/api/reset` | — | wipe user ingests, restore fixture-only state |
| GET | `/api/tests` | — | scored test list (sortable payload) |
| GET | `/api/heatmap` | — | suite × week grid data |
| GET | `/api/trends` | — | weekly buckets (last 8 ISO weeks, zero-filled), top-offender per-week series, 14d-vs-prior-14d regressions, waste estimate |
| GET | `/api/quarantine` | — | quarantine ledger |
| POST | `/api/quarantine/apply` | — | run auto-quarantine now |
| GET | `/api/owners` | — | per-owner rollup |
| GET | `/api/policy` | — | current policy |
| POST | `/api/policy` | `{...fields}` | update policy (validated) |
| GET | `/api/gate` | `?max-score=N` (default 50, 0–100) | CI gate verdict `{ok, maxScore, checkedAt, failing[], expiredQuarantines[]}` — mirrors `flakeguard gate`, read-only |
| GET | `/api/history` | — | recent ingests ring buffer (8) with full snapshots |
| GET | `/api/export` | `?format=json\|md\|csv` | attachment download (md = flake report, csv = per-test rows) |
| GET | `/api/docs` | — | `{markdown, html}` — this document |
| * | `/api/*` (unknown) | — | JSON 404 with an endpoint hint |

## UI guide

Tabs: **Dashboard · Heatmap · Quarantine · Owners · Trends · Policy · History · Docs**.

- **Dashboard** — ingest card (server-side path input + paste-report textarea + Reset),
  stat tiles (runs, tests, flakes, quarantined, worst score), worst-tests leaderboard
  (click a row → run-by-run timeline drawer: ✓/✗, duration, retries), findings grouped
  by rule code, JSON/MD/CSV export.
- **Heatmap** — suite × week grid with intensity-shaded cells.
- **Quarantine** — active vs expired columns + "Apply policy" button.
- **Owners** — per-owner cards with their flaky tests (CODEOWNERS routing).
- **Trends** — weekly flake bars (runs / failures / problem tests over the last 8 ISO weeks,
  zero-filled), top-offender list with ▁▂▃▄▅▆▇█ sparklines of weekly fails, a score-regression
  table (recent 14 days vs the prior 14 days, flagged when the score jumps ≥ 10 to ≥ 25), four
  stat cards (waste estimate, regressions, problem tests last week, worst current score) and a
  CI-waste estimate note.
- **Policy** — form for the six policy fields (GET/POST /api/policy), plus a **CI gate** card:
  set a max score (0–100), hit "Run gate" and the verdict of `GET /api/gate?max-score=N` renders
  inline (green pass, or the failing tests + expired quarantines in red).
- **History** — past ingests; click to revisit a full snapshot.

## CLI ⇄ UI parity

| CLI | Workspace UI |
|---|---|
| `ingest <dir>` / paste JSON | Dashboard ingest card (path input / paste textarea) |
| `score` | Dashboard leaderboard + test timeline drawer |
| `heatmap` | Heatmap tab |
| `trends` | Trends tab |
| `quarantine list` / `apply` | Quarantine board + Apply button |
| `report --owner @team` | Owners tab |
| `policy show` / `set` | Policy tab form |
| `gate --max-score 50` | Policy tab CI gate card (`GET /api/gate`); wire the CLI into CI for the exit code |
| `demo` | fixture pre-ingested at boot; Reset restores it |

Both surfaces call the same engine modules — the UI is a viewer, never a second brain.

## Rules catalog

| Code | Severity | Catches | Fix recipe |
|---|---|---|---|
| F001 `flake.flip-rate` | high | flipRate ≥ 0.5 over ≥ minRuns — chronic alternator | deflake the test (isolate time/randomness/network); don't just retry |
| F002 `flake.chronic-failure` | critical | weighted failRate ≥ 0.9 — not flaky, broken | fix or delete; a failing test is not a flake |
| F003 `quarantine.expired` | high | ledger entry past its expiry — quarantined tests can't hide forever | fix the test now; the quarantine budget is spent |
| F004 `flake.retry-budget` | medium | retryRate ≥ 0.4 or retries > retryBudget — blind retry masking | cap retries and treat the underlying race |
| F005 `owner.unmapped` | low | file matches no CODEOWNERS pattern | add an owner so flake debt routes somewhere |
| F006 `verdict.low-confidence` | info | fewer runs than minRuns | ingest more runs before trusting the verdict |

Golden demo outcome (bundled fixture, verified by `demo`): **48 runs · 11 tests tracked ·
10 findings** (1 critical / 5 high / 2 medium / 1 low / 1 info) · per rule **F001:4,
F002:1, F003:1, F004:2, F005:1, F006:1** · **2 flaky · 1 failing · 4 quarantined ·
1 expired · worst score 76**.

## How it helps developers

1. **Signal from noise** — the score separates the alternator (real flake) from the
   chronic failure (real bug) from the rare run (not enough evidence).
2. **Quarantine with a clock** — auto-quarantine keeps CI green without letting tests
   rot: expiry dates turn "temporarily disabled" into a tracked debt with an owner.
3. **Ownership routing** — CODEOWNERS mapping means every flake lands on a team dashboard,
   not in a shared void.
4. **CI gate** — `gate` fails the pipeline on expiring quarantines or over-budget scores,
   so flake debt is paid down, not accumulated.

## Limitations (honest)

- Scores are **weighted heuristics** (flip / fail / retry blend with time decay) — not
  hypothesis tests or confidence intervals.
- Requires ingested CI history (JSON / JUnit). It does **not** scan application source
  trees for flakes by itself.
- Quarantined tests are excluded from the score gate by design — easy to misread as “green
  means no flakes.”
- Demo uses a frozen `DEMO_AS_OF` clock so F003 expiry stays deterministic; production
  `gate` / UI use wall clock.

## What's new in v0.2.0

- **Trends engine** — a new pure module (`src/engine/trends.ts`) that buckets the store into the
  last 8 ISO weeks (runs, failures, distinct problem tests, new/resolved vs the adjacent previous
  week), picks the top 6 offenders by current score with a weekly runs/fails/flips series
  (sparkline blocks ▁▂▃▄▅▆▇█), detects score regressions (recent 14 days vs the prior 14 days via
  `computeMetrics` anchored at each window's end; flagged when the score jumps ≥ 10 to ≥ 25 with
  ≥ 3 counted runs per window) and estimates CI waste (Σ retries × duration + failed durations,
  rendered like `≈ 4m 12s`). Surfaces: `flakeguard trends [--json]`, `GET /api/trends`, Trends tab.
- **CI gate via API + UI** — `GET /api/gate?max-score=N` mirrors the CLI gate exactly (default 50,
  validated 0–100, 400 with an actionable message otherwise; read-only) and the Policy tab gains a
  gate card that renders the verdict inline.
- Version 0.2.0.
