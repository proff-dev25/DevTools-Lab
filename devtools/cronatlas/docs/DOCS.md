# CronAtlas — a repo-wide schedule census & auditor

> Every cron expression, interval and workflow schedule in your repository — validated, humanized, with upcoming run times — in one census, one severity-scored report, one CI gate, one web UI.

## 1. What is CronAtlas?

CronAtlas is a standalone, open-source **schedule census & auditor**. It scans a TypeScript/JavaScript project for every *scheduled job* — `cron.schedule(...)` calls, `CronJob` instances, NestJS `@Cron` decorators, node-schedule `scheduleJob`, BullMQ patterns and `repeat` options, GitHub Actions `schedule:` blocks, and plain `crontab` files — and turns them into:

- a **schedule census** — one row per declaration: the expression, a humanized cadence, the kind, the location, the timezone, and the next 3 UTC run times,
- **severity-scored findings** (C001–C006) with stable, diff-friendly ids — invalid expressions, duplicate schedules, hot-loop heavy jobs, DST risks, interval-literal junk,
- a **CI audit gate** with baseline files for incremental adoption,
- a **typed `cron-atlas.ts` codegen** — a manifest of every schedule plus a dependency-free humanizer and UTC next-run calculator.

It ships as a CLI (`cronatlas scan | census | explain | audit | baseline | codegen | demo`) and a small Express web UI with full CLI ⇄ UI parity. No test framework, no build step, no cron library — validation and next-run math are implemented by hand, regex-based and deterministic.

## 2. The problem

Scheduled jobs are the least-reviewed code in most repositories. They are scattered across libraries, decorators, CI YAML and legacy crontabs, written once, and never looked at again — until they don't run, or run too much:

| Failure mode | Typical symptom |
| --- | --- |
| Invalid cron expression (`60 * * * *`) | The scheduler throws at boot — or silently never runs the job |
| The same expression declared in 3 places | Cadence changes, one copy is missed, double-billing or double-mailing |
| A heavy sync/report/backup job every minute | CPU pinned at 100%, queues back up, other jobs starve |
| A job pinned to the 02:00 hour with no timezone | On DST-shift days 02:xx doesn't exist — the job runs twice or never |
| `'every 10 minutes'` passed where cron is expected | Most schedulers throw — or worse, silently treat it as junk |
| No idea what runs when | Nobody can answer "what will fire tonight at 3am?" without grep archaeology |

Code review catches none of this reliably. CronAtlas makes the whole schedule surface visible in one census and testable in one gate.

## 3. Features — CLI ⇄ UI

| Feature | CLI | Web UI |
| --- | --- | --- |
| Schedule census (expression, humanized, kind, tz, next runs) | `census` | Schedules tab |
| Severity-scored findings | `scan` | Findings tab (+ severity filters) |
| Humanize one expression + next 5 runs | `explain '<expr>'` | census rows (next 3 runs) |
| JSON report | `scan --json` / `--out` | `GET /api/report` |
| CI audit gate + baselines | `audit` / `baseline` | — (the gate belongs in CI) |
| Typed manifest codegen | `codegen` | Codegen tab + copy button |
| Full documentation | — | Docs tab (`GET /api/docs`) |
| Re-scan on demand | re-run the command | Re-scan button (`POST /api/scan`) |
| **Analyze any project (input)** | `scan /path/to/project` | **Analyze any project** card (Schedules tab) + `POST /api/scan {"path": …}` |
| Scan history | re-run per target | Recent scans card (`GET /api/history`) |
| Report export | `scan --json --out <file>` | `⬇ JSON` / `⬇ MD` buttons (`GET /api/export`) |

## 4. Architecture

```
cronatlas/
├── bin/cronatlas.mjs          # node launcher (tsx register → CLI)
├── src/
│   ├── cli/index.ts           # Commander CLI: scan / census / explain / audit / baseline / codegen / demo
│   ├── server/index.ts        # Express: /api/* + static UI (default port 3105)
│   ├── ui/                    # vanilla SPA: index.html, styles.css, app.js
│   ├── md.ts                  # dependency-free Markdown → HTML (Docs tab)
│   └── engine/
│       ├── walk.ts            # deterministic walker (skips junk dirs, >1MB files)
│       ├── cron.ts            # hand-rolled cron engine: validation, humanizer, UTC next-run math
│       ├── scanners/
│       │   ├── code.ts        # cron.schedule / CronJob / @Cron / scheduleJob / BullMQ in code
│       │   ├── workflows.ts   # .github/workflows schedule: - cron:
│       │   └── crontab.ts     # `crontab` / *.cron files
│       ├── rules.ts           # C001–C006 with stable ids
│       ├── codegen.ts         # typed cron-atlas.ts generator
│       ├── reporter.ts        # version, JSON, ANSI tables, Markdown export
│       └── types.ts           # shared contracts (ScheduleEntry, Finding, CronAtlasReport…)
├── fixtures/demo-app/         # deliberately broken demo repo (13 schedules, 5 findings)
└── docs/DOCS.md               # this file
```

Data flow:

```
 ┌──────────────────── sources ────────────────────┐
 │ code (.ts/.tsx/.js/.jsx/.mjs/.cjs)              │
 │ .github/workflows/*.yml|yaml                    │
 │ crontab / *.cron                                │
 └──────────────────────┬──────────────────────────┘
                        ▼
      scanners/{code, workflows, crontab}   → extracted declarations
                        ▼
      cron.ts — validate 5-field syntax / aliases / intervals,
                humanize, compute next UTC runs
                        ▼
      rules.ts — C001–C006, severity, stable ids
                        ▼
      CronAtlasReport { meta, schedules[], findings[], stats }
                        ▼
        ┌──────────────┴──────────────┐
        ▼                             ▼
  CLI (tables / JSON / gate)    Express server → web UI
```

## 5. Quickstart (30 seconds)

```bash
bun install                                      # or npm install
bun run cli -- scan fixtures/demo-app            # human-readable report
bun run cli -- scan fixtures/demo-app --json     # machine-readable report
bun run demo                                     # scan the fixture + verify the golden counts
PORT=3105 bun src/server/index.ts                # web UI on http://localhost:3105
```

The bundled fixture is deliberately broken: 13 schedules · 5 findings — 1 high / 2 medium / 1 low / 1 info.

## 6. CLI reference

| Command | Flags | What it does | Exit codes |
| --- | --- | --- | --- |
| `cronatlas scan [dir]` | `--json`, `--out <file>` | Print summary + census + findings (optionally JSON / write JSON) | 0, 2 |
| `cronatlas census [dir]` | `--json` | The schedules table only — expression, humanized, kind, file:line, timezone, next 3 UTC runs | 0, 2 |
| `cronatlas timeline [dir]` | `--hours <n>` (1–168, default 24), `--json` | The merged burst timeline for the next N hours — runs per hour, collision minutes (≥2 jobs in the same UTC minute), busiest hour, quiet hours | 0, 2 |
| `cronatlas explain '<expr>'` | — | Humanize one expression + its next 5 UTC run times; a bad expression prints which field failed | 0, 2 |
| `cronatlas audit [dir]` | `--max-severity <level>` (default `high`), `--baseline <file>` | Exit 1 if any finding at severity ≥ max survives the baseline | 0, 1, 2 |
| `cronatlas baseline [dir]` | `--out <file>` (default `.cronatlas-baseline.json`) | Write current finding ids as `{"ids":[…]}` | 0, 2 |
| `cronatlas codegen [dir]` | `--out <file>` | Generate typed `cron-atlas.ts` (stdout or file) | 0, 2 |
| `cronatlas demo` | — | Scan the bundled fixture and verify the golden counts | 0, 1 |

Exit codes: **0** clean / within gate / demo golden matched · **1** audit gate failed / demo golden mismatch · **2** usage error (bad dir, bad expression, bad baseline, unknown flag).

A baseline is plain JSON — `{"ids": ["C001:60 * * * *:src/jobs/heavy-sync.service.ts:18", …]}`. Commit one and the gate only fails on *new* schedule rot. Ids are `CODE:EXPR:file:line` (C002 is `C002:<expr>`, C006 is `C006:repo`), so they are stable for a given expression at a given location; moving code changes the id, which deliberately re-flags it during refactors.

Paths: all tool-owned paths resolve via `import.meta.url` (never `process.cwd()`); relative arguments resolve against the CronAtlas package directory, absolute paths audit external repositories.

## 7. HTTP API (default port 3105)

| Method | Path | Response |
| --- | --- | --- |
| GET | `/api/health` | `{ok: true, name: "cronatlas", version, uptimeSec, scheduleCount, scannedAt}` |
| GET | `/api/report` | Full `CronAtlasReport` JSON (boot scan of `fixtures/demo-app`) |
| POST | `/api/scan` | Re-scan and return the fresh report — `{"path": "/any/project"}` audits any folder; omitting `path` rescans the current target (the demo fixture until you set one). Bad/missing dir → 400 with an actionable message |
| POST | `/api/scan/reset` | Restore the bundled demo fixture as the scan target |
| GET | `/api/codegen` | `{file: "cron-atlas.ts", content}` |
| GET | `/api/history` | Last 8 scans, newest first (`{entries: [{id, at, target, summary, report}]}`) |
| GET | `/api/timeline?hours=N` | The burst timeline for the next N hours (1–168, default 24): `{meta, totals, perHour, collisions}` (`TimelineResult`) — collision minutes list every job firing in the same UTC minute |
| GET | `/api/export?format=json\|md\|csv` | Download the current report as an attachment (`cronatlas-report.json` / `cronatlas-report.md` / `cronatlas-schedules.csv`) |
| GET | `/api/docs` | `{markdown, html}` — this document rendered |
| GET | `/` | The web UI (`__XT_PORT__` template placeholders replaced with the real port) |
| * | unknown `/api/*` | JSON 404 |

HTML and API responses carry `Cache-Control: no-store`. The port comes from `process.env.PORT` and defaults to 3105.

## 8. Web UI guide

Five tabs, vanilla JS, no build step, no CDN:

- **Schedules** — four stat cards (Total schedules / Invalid / Hot loops / DST risks), a Re-scan button, `⬇ JSON` / `⬇ MD` / `⬇ CSV` export buttons, the **Analyze any project** card (a text input for "Project folder to analyze" plus **Analyze** and **Demo fixture** buttons), the **Recent scans** card (click an entry to reopen its full report), and the full census table: expression, humanized cadence, kind badge, mono `file:line`, timezone, next 3 UTC runs, frequency chip, and ok/invalid status.
- **Findings** — severity filter chips (All / Critical / High / Medium / Low / Info) and one card per finding: severity-colored code chip, title, message, mono `file:line`, and a `→ Fix:` action line. An empty state appears when a filter matches nothing.
- **Timeline** — the burst timeline & collision radar: an hours select (24/48/72/168) + refresh, four stat cards (Estimated runs / Collision minutes / Busiest hour / Quiet hours), a per-hour bar chart for the UTC window, and one card per collision minute listing every job that fires there (`expr — file:line`).
- **Codegen** — the generated `cron-atlas.ts` in a scrollable `<pre>` with a copy button (Clipboard API with a `textarea` fallback).
- **Docs** — `docs/DOCS.md`, rendered server-side by the dependency-free Markdown renderer.

Tab data is lazy-loaded on first open and cached in memory; skeletons show while loading; if the API is unreachable you get `⚠ API unreachable — is the CronAtlas server running?`. The layout is responsive: stat cards go 4 → 2 columns under 900px and 1 column under 560px, with custom-styled scrollbars throughout.

## 9. CLI ⇄ UI parity

| Data | CLI surface | UI surface | Same source |
| --- | --- | --- | --- |
| Full report | `scan` output | Schedules + Findings tabs | `scan()` |
| Census | `census` | Schedules tab table | `schedules[]` |
| Findings | findings table | Finding cards | `findings[]` |
| Explain / next runs | `explain` | census "NEXT 3 RUNS" column | `nextRuns()` |
| Codegen | `codegen` | Codegen tab | `generateCronAtlas()` |
| Burst timeline | `timeline` | Timeline tab | `buildTimeline()` + `cronMatches()` |
| Docs | `docs/DOCS.md` | Docs tab | same file via `/api/docs` |

## 10. How it helps engineers — three concrete scenarios

### Scenario A — "what runs tonight?" (the 3am question)

You inherit a service and must freeze deploys during a maintenance window. `cronatlas census .` prints every schedule in one table — code, CI, and legacy crontabs — humanized (`every 15 minutes`, `at 03:00, on Wed`), with the next UTC run times. One entry reads `0 3 * * 3` in `.github/workflows/nightly.yml` — exactly the job that would fire mid-window. Ten seconds to find, no grep archaeology.

### Scenario B — pre-deploy CI gate

Add one step to CI:

```yaml
- run: bun run cli -- audit . --max-severity high
```

The first run fails (an invalid `60 * * * *` is in the report), so you generate a baseline once:

```bash
bun run cli -- baseline . --out .cronatlas-baseline.json
bun run cli -- audit . --baseline .cronatlas-baseline.json   # exit 0
```

Commit the baseline. From then on the gate is silent about known debt and turns red **only for new schedule rot** — a freshly broken expression, a duplicate cadence, a new every-minute heavy job. That is exactly the diff you want a reviewer to look at.

### Scenario C — hunting down the CPU-eater

A staging box pins a core every night. `cronatlas scan .` flags **C003 (medium): Hot-loop heavy job** — `* * * * *` in `heavy-sync.service.ts`, whose hint and path match a heavy-work pattern (`sync|report|digest|clean|email|backup|index|migrat`). It also flags **C004 (low)** for the nightly digest pinned to 02:00 with no timezone — which explains why that job mysteriously "ran twice" on the last Sunday of October. Both fixes are one-liners now that the schedule surface is visible.

## 11. What it scans

| Source | Files | Extracts |
| --- | --- | --- |
| Code | `.ts` `.tsx` `.js` `.jsx` `.mjs` `.cjs` (≤1MB) | `cron.schedule('expr')`, `new CronJob('expr')`, `@Cron('expr')`, `scheduleJob('expr')`, `{ pattern: 'expr' }`, `{ repeat: { cron: 'expr' } }`, `repeat: { every: <number> }` — plus a `timeZone`/`tz` option within ~300 chars and a job-name hint around the call |
| CI | `.github/workflows/*.yml|yaml` | `schedule:` blocks — `schedule:\n  - cron: 'expr'` (always UTC) |
| Crontab | any file named `crontab` or `*.cron` | each non-comment line `m h dom mon dow cmd` (plus `@alias cmd`); env assignments like `SHELL=` are skipped |

The walker skips `node_modules/`, `.git/`, `dist/`, `build/`, `.next/`, `coverage/` and any file larger than 1MB, and sorts deterministically so repeated scans produce identical output. Supported syntax: `*`, lists `a,b`, ranges `a-b`, steps `*/n` and `a-b/n`, and the aliases `@minutely/@hourly/@daily/@midnight/@weekly/@monthly/@yearly/@annually`.

## 12. Rules reference

| Code | Severity | Meaning | Stable id |
| --- | --- | --- | --- |
| C001 | high | Invalid/unparseable cron expression — CronAtlas prints the first bad field | `C001:<expr>:<file>:<line>` |
| C002 | medium | Duplicate schedule — identical expression declared in 2+ locations | `C002:<expr>` |
| C003 | medium | Hot-loop heavy job — every-minute schedule (`* * * * *`, `*/1 * * * *`, `@minutely`, or an interval ≤ 60000 ms) whose job hint or file path matches `/sync|report|digest|clean|email|backup|index|migrat/i` | `C003:<file>:<line>` |
| C004 | low | DST risk — hour field covers 02:00–02:59 (exactly `2` or a range/step whose expansion contains 2) and NO explicit timezone option | `C004:<file>:<line>` |
| C005 | info | Interval-literal junk — a string that is not valid cron and not an alias passed where cron is expected (e.g. `'every 5 minutes'`) | `C005:<file>:<line>` |
| C006 | info | Census zero — the repo contains no schedules at all | `C006:repo` |

Severity order: critical > high > medium > low > info (no critical findings in v0.1 — the enum is kept for parity across the tool family).

## 13. Limitations & roadmap

**Known limitations**

- Cron parsing and next-run math are **hand-rolled** (no cron library) — good enough for repo census, not a full cron-spec implementation.
- Extraction is **regex-based**, not AST: expressions built at runtime (`cron.schedule(buildExpr())`), string concatenation, and indirect scheduling are not tracked. Literal expressions in the supported call shapes *are* tracked.
- **C003** and **C004** are **heuristics**: C003 keys off a path/hint regex for “heavy” jobs; C004 flags hour-2 windows without a timezone — neither is a guarantee of runtime behavior.
- Next-run math is **UTC-only** — deliberate, not a bug: local-time scheduling is exactly where DST lives, and C004 exists to push you to pin timezones. CronAtlas shows you the UTC clock, not the wall clock.
- Next runs are computed at scan time and frozen into the report; the report is a snapshot, not a live calendar.
- There is no persistence: scan history lives in an in-memory ring buffer (last 8) and dies with the server process.
- Crontab users/cron.d directories and 6-field (seconds) cron syntax are not parsed; month/weekday names (`JAN`, `MON`) are not supported — numbers only.
- BullMQ `{ pattern }` is matched by key anywhere in a file, which can pick up unrelated objects that happen to have a `pattern` property.

**Roadmap**

- Local-time next-run projection for tz-pinned schedules.
- 6-field (with seconds) cron support and `@reboot` crontab lines.
- Persistence for history (SQLite/JSONL) and per-branch diffing.
- VS Code extension: inline warnings on schedule declarations.

## 14. FAQ

**Why regex instead of an AST?** Zero dependencies, millisecond scans on large repos, deterministic ids. The documented dynamic-expression misses are the trade-off; an AST pass is on the roadmap.

**Why is the next-run math UTC-only?** Two reasons: it makes `nextRuns()` deterministic regardless of the machine's timezone, and DST is a *local-time* problem — CronAtlas would rather flag the risk (C004) than hide it behind a wall-clock projection.

**Does C004 fire for every hourly job?** No. `*` hours are excluded on purpose — flagging every hourly job would drown the signal. C004 fires when the hour field *restricts* to a window that covers 02:00–02:59 (exactly `2`, or a range/step containing 2) and no timezone is pinned.

**Does the web server only audit the fixture?** No. It boots on the bundled `fixtures/demo-app` so the demo is self-contained, but the Schedules tab's **Analyze any project** card (or `POST /api/scan {"path": …}`) points it at any folder on this machine — the same deterministic engine the CLI runs. `POST /api/scan/reset` returns to the demo fixture at any time.

**Is scanning another project safe?** Yes — CronAtlas only reads files (≤1MB each, skipping the usual junk dirs) and never executes anything it finds.

**Windows?** Yes. All report paths are posix-normalized for stability across platforms.

## 15. Contributing

```bash
bun install
bunx tsc --noEmit                              # typecheck must stay clean
bun run cli -- scan fixtures/demo-app          # golden: 13 schedules · 5 findings
bun run demo                                   # golden gate — exit 1 on mismatch
```

`fixtures/demo-app` is the golden test: it must always produce exactly **13 schedules · 5 findings — 1 high / 2 medium / 1 low / 1 info** (C001, C002, C003, C004, C005 exactly once each). If you change the engine, make the fixture agree — and keep the no-build-step, no-test-framework, no-CDN philosophy intact. PRs welcome.

## 16. License

MIT © Anik Paul — see `LICENSE`.

## Analyze any project from the UI

The Schedules tab has an **Analyze any project** card. Type any project folder path on this machine
(absolute, or relative to the CronAtlas root) and press **Analyze** — the same deterministic engine
the CLI runs will census that project's schedules and render the census table, findings and
codegen. **Demo fixture** restores the bundled example at any time.

- API: `POST /api/scan` with `{"path": "/path/to/project"}` (400 with an actionable message when the path is missing/not a directory); `POST /api/scan/reset` returns to the demo fixture.
- CLI parity: `cronatlas scan /path/to/project` does exactly the same scan.

## Pro features

### Scan history

Every scan — boot, demo restore or "analyze any project" — is recorded in an in-memory
ring buffer (last 8). The Schedules tab's **Recent scans** card lists them (target, time,
schedule/finding summary); clicking an entry reopens that full report instantly.

- API: `GET /api/history` → `{ entries: [{ id, at, target, summary, report }] }` (newest first).

### Report export

Download the current report as a standalone file from the Schedules tab toolbar.

- `⬇ JSON` → `cronatlas-report.json` — the full machine-readable report.
- `⬇ MD` → `cronatlas-report.md` — a GitHub-ready Markdown document (summary table,
  findings table, schedules table).
- `⬇ CSV` → `cronatlas-schedules.csv` — the schedule census as a spreadsheet-friendly table
  (expression, kind, file, line, timezone, valid, interval, next 3 UTC runs, error).
- API: `GET /api/export?format=json`, `?format=md` or `?format=csv`
  (served with `Content-Disposition: attachment`).

### CLI additions

```bash
cronatlas explain '*/15 * * * *'   # humanize one expression + next 5 UTC runs
cronatlas census fixtures/demo-app # the schedules table only
cronatlas timeline fixtures/demo-app --hours 48  # burst timeline + collision minutes
cronatlas demo                     # scan the fixture + verify the golden counts
```

## What's new in v0.2.0

**Burst timeline & collision radar.** Until v0.2 CronAtlas computed next runs *per schedule*;
the new Timeline answers the fleet-level question — *when do jobs fire together?*
`cronatlas timeline` (or the Timeline tab) merges every valid schedule into one UTC window
(1–168 hours, default 24), estimates runs per hour, and lists **collision minutes** where ≥2
distinct schedules fire in the same minute — the minutes where a deploy, a backup and a digest
can starve each other. Sub-minute BullMQ intervals contribute hourly run estimates only (the
response's `windowNote` says so). Everything stays deterministic and UTC-based, like the census.

- CLI: `cronatlas timeline [dir] --hours <n> --json`
- API: `GET /api/timeline?hours=N` → `{meta, totals, perHour, collisions}` (`TimelineResult`)
- UI: **Timeline** tab — hours select (24/48/72/168), per-hour bar chart, collision list
- **CSV export** — `⬇ CSV` / `GET /api/export?format=csv` → `cronatlas-schedules.csv`
