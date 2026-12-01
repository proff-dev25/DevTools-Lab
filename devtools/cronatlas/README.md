# CronAtlas

![license](https://img.shields.io/badge/license-MIT-22d3ee)
![status](https://img.shields.io/badge/status-beta-orange)
![node](https://img.shields.io/badge/node-%3E%3D20-blue)
![bun](https://img.shields.io/badge/bun-tested-f472b6)
![golden](https://img.shields.io/badge/golden-13%20schedules%20%C2%B7%205%20findings-22d3ee)

**A repo-wide schedule census & auditor.**

CronAtlas scans a TypeScript/JavaScript project for every scheduled job — `cron.schedule(...)`, `new CronJob(...)`, NestJS `@Cron`, node-schedule `scheduleJob`, BullMQ patterns and `repeat` intervals, GitHub Actions `schedule:` blocks, and plain `crontab` files — validates each expression, humanizes the cadence, computes the next UTC run times, and flags **schedule rot**: invalid expressions, duplicate schedules, hot-loop heavy jobs, DST risks. From one CLI and one web UI with full parity.

## Why

Scheduled jobs are written once and never reviewed again:

- `60 * * * *` → the scheduler throws at boot, or the job silently never runs
- the same expression in 3 files → cadence changes, one copy is missed
- a heavy sync every minute → CPU pinned, queues starve
- hour `2` with no timezone → 02:xx doesn't exist on DST-shift days
- `'every 10 minutes'` where cron is expected → junk that never runs

CronAtlas makes the whole schedule surface visible and testable.

## 30-second quickstart

```bash
bun install
bun run cli -- scan fixtures/demo-app           # 13 schedules · 5 findings: 1 high / 2 medium / 1 low / 1 info
bun run cli -- census fixtures/demo-app         # the schedules table (expression, humanized, tz, next 3 runs)
bun run cli -- explain '*/15 * * * *'           # humanize one expression + next 5 UTC runs
bun run cli -- audit fixtures/demo-app          # exit 1 — gate works
bun run cli -- baseline fixtures/demo-app --out /tmp/ca.json
bun run cli -- audit fixtures/demo-app --baseline /tmp/ca.json   # exit 0 — within baseline
bun run demo                                    # golden gate — exit 1 on mismatch
PORT=3105 bun src/server/index.ts               # web UI → http://localhost:3105
```

## What you get

- **Schedule census** — every cron/interval/workflow/crontab declaration: expression, humanized cadence, kind badge, `file:line`, timezone, next 3 UTC runs
- **Burst timeline & collision radar** — the merged UTC view of when jobs fire together: runs per hour, busiest hour, quiet hours, and the exact collision minutes (`timeline` / Timeline tab)
- **Findings C001–C006** — stable ids (`C001:<expr>:<file>:<line>`), severity-scored (critical → info)
- **CI audit gate** — `audit` exits 1 on any finding ≥ `--max-severity` that isn't excluded by a committed baseline
- **Typed codegen** — `cron-atlas.ts`: `AtlasSchedule` interface, sorted `SCHEDULES`, `describeCron()` humanizer, `nextRuns()` calculator — zero imports, compiles clean
- **Web UI** — Schedules (stats + census + analyze-any-project + history), Findings (severity filters), Timeline (burst radar), Codegen (copy button), Docs — no build step, no CDNs

## CLI

| Command | Flags | Exit codes |
| --- | --- | --- |
| `scan [dir]` | `--json`, `--out <file>` | 0 / 2 |
| `census [dir]` | `--json` | 0 / 2 |
| `timeline [dir]` | `--hours <n>` (1–168, default 24), `--json` | 0 / 2 |
| `explain '<expr>'` | — | 0 / 2 |
| `audit [dir]` | `--max-severity <level>` (default high), `--baseline <file>` | 0 / 1 / 2 |
| `baseline [dir]` | `--out <file>` (default `.cronatlas-baseline.json`) | 0 / 2 |
| `codegen [dir]` | `--out <file>` | 0 / 2 |
| `demo` | — | 0 / 1 |

## Analyze any project

The web UI's Schedules tab has an **Analyze any project** card: type any project folder path on this machine and press **Analyze** — the same deterministic engine the CLI runs censuses that project's schedules and re-renders everything. **Demo fixture** restores the bundled example at any time.

- API: `POST /api/scan {"path": "/path/to/project"}` · `POST /api/scan/reset`
- CLI parity: `cronatlas scan /path/to/project` runs the identical scan

## Pro features

- **Scan history** — the last 8 scans (boot, demo, custom targets) with one-click reopen (`GET /api/history`)
- **Report export** — `⬇ JSON` / `⬇ MD` / `⬇ CSV` downloads from the Schedules tab (`GET /api/export?format=json|md|csv`)
- **Burst timeline** — collision minutes + per-hour run estimates for the next N hours (`cronatlas timeline` / `GET /api/timeline` / Timeline tab)
- **`explain`** — humanize any expression and print its next 5 UTC run times

## Learn more

- Full documentation: [`docs/DOCS.md`](docs/DOCS.md) (also served in the UI's Docs tab via `/api/docs`)
- Architecture, the three engineer scenarios (3am question, CI gate, CPU-eater hunt), HTTP API tables and limitations live there.

## Rules reference

| Code | Severity | Meaning |
| --- | --- | --- |
| C001 | high | Invalid/unparseable cron expression — the first bad field is reported |
| C002 | medium | Duplicate schedule — identical expression in 2+ locations |
| C003 | medium | Hot-loop heavy job — every-minute schedule + `/sync|report|digest|clean|email|backup|index|migrat/i` hint or path |
| C004 | low | DST risk — hour field covers 02:00–02:59 with no explicit timezone |
| C005 | info | Interval-literal junk — `'every 10 minutes'` where cron is expected |
| C006 | info | Census zero — no schedules found at all |

## Design notes

- **Deterministic** — same input directory ⇒ identical schedules, findings, ids and ordering (sorted everywhere).
- **Hand-rolled cron** — 5-field validation, humanization and UTC next-run math are implemented in-house (no cron library); **C003** (heavy-job hint/path regex) and **C004** (hour-2 DST window) are heuristics, not proofs.
- **`npm run demo`** rescans `fixtures/demo-app` and exits **1** if the golden **13 schedules · 5 findings** drift.
- **No build step** — TypeScript runs via tsx; the UI is vanilla HTML/CSS/JS; docs render with a tiny dependency-free Markdown engine.
- **cwd-independent** — every tool-owned path anchors to `import.meta.url`; the CLI behaves identically from any working directory.
- **Read-only** — CronAtlas never executes anything it scans.

## License

MIT © Anik Paul — see [LICENSE](LICENSE).
