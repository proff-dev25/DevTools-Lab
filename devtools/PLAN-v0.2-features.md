# DevTools Lab — v0.2.0 Feature Plan
### CronAtlas · FlagScope · ErrorAtlas · TimeCop

**Scope:** additive feature release for the 4 newest tools only.
**Explicitly untouched:** the hub (`/home/z/my-project/src/app`), EnvLedger (3101), PageProof (3102), QueueLens (3103), RaceBench (3104), all mini-service symlinks, and every existing rule / fixture / golden constant / route / command inside the 4 tools below.

---

## 1. Codebase analysis (what already exists)

All four tools share the same architecture: Express server (`h()` error wrapper, `no-store`, JSON 404 hint), Commander CLI, vanilla-JS UI with lazy-loaded cached tabs, `XTransformPort` query marker, dependency-free docs renderer, and these **pro features already shipped in v0.1.0**:

| Tool | Port | Rules | Existing pro features |
|---|---|---|---|
| CronAtlas | 3105 | C001–C006 | history ×8, export JSON+MD, codegen `cron-atlas.ts`, analyze-any-path, audit gate + baseline, demo golden |
| FlagScope | 3106 | F001–F006 | history ×8, export JSON+MD, codegen `flags.ts`, analyze-any-path, audit gate + baseline, demo golden |
| ErrorAtlas | 3107 | A001–A006 | history ×8, export JSON+MD, codegen `error-codes.ts`, analyze-any-path, audit gate + baseline, demo golden |
| TimeCop | 3108 | T001–T008 | history ×8, export JSON+MD, codegen `safe-time.ts`, analyze-any-path, audit gate + baseline, demo golden |

### Gaps identified (v0.1 → v0.2 opportunity)

1. **CronAtlas** — computes next runs *per schedule*, but there is no **merged view of the whole fleet**: when do jobs fire together? Which hour is busiest? Where do heavy jobs collide? → schedule *bursts* are invisible today.
2. **FlagScope** — findings are severity counts only. There is **no numeric hygiene score** for trend tracking, and no **actionable cleanup plan** (what to delete, rename, align) that a developer can execute in one sitting.
3. **ErrorAtlas** — the registry is machine-readable, but there is no **client-facing artifact**: API consumers have nothing like a published error contract (docs + OpenAPI `responses` map).
4. **TimeCop** — tz literals are counted (census) and bad ones flagged (T006), but literals are **never resolved**: which zones does the codebase actually use, at what UTC offset? And T008 flags legacy APIs without a **migration checklist**.
5. **All four** — export supports JSON + MD only; **CSV is absent everywhere**.

---

## 2. Feature set per tool (all additive)

### 2.1 CronAtlas (3105) — Burst timeline & collision radar
- **Engine** — new `src/engine/timeline.ts` + additive `cronMatches(expr, date)` in `cron.ts`:
  - `GET /api/timeline?hours=N` (1–168, default 24) →
    `{ meta, totals: { schedules, validSchedules, estimatedRuns, collisionMinutes, busiestHourIso, busiestHourRuns, quietHours }, perHour: [{ hourIso, runs }], collisions: [{ minuteIso, count, jobs: [{ expr, kind, file, line }] }] }`
  - Collisions = UTC minutes where ≥2 distinct valid schedules fire (top 50 returned, full count in `totals`); sub-minute BullMQ intervals contribute hourly run estimates only (documented).
- **CLI** — `cronatlas timeline [dir] --hours <n> --json`: per-hour bar table + collisions table.
- **UI** — new **Timeline** tab: hours select (24/48/72/168) + refresh, 4 stat cards, per-hour bar chart, collision list.
- **CSV** — `/api/export?format=csv` → `cronatlas-schedules.csv` (expression, kind, file, line, timezone, valid, interval_ms, next runs ×3, error).

### 2.2 FlagScope (3106) — Hygiene score & cleanup plan
- **Engine** — new `src/engine/score.ts` + `src/engine/cleanup.ts`:
  - `GET /api/score` → `{ score (0–100), grade A–F, deductions: [{ code, reason, count, weight, total }], breakdown }`
    - Formula: start 100; subtract per finding — F001 −12, F002 −10, F006 −6, F003 −5, F004 −4, F005 −3; clamp ≥0. Grades: ≥90 A, ≥75 B, ≥60 C, ≥40 D, else F.
  - `GET /api/cleanup` → `{ file: "flag-cleanup-plan.md", markdown, groups }` — prioritized checklist: delete stale (F002), resolve ghosts (F001), add owners/expiries (F003), rename zombies (F005), align default drift (F006), un-nest (F004) + suggested PR title + verification steps.
- **CLI** — `flagscope score [dir] --json` · `flagscope cleanup [dir] --out <file>`.
- **UI** — new **Cleanup** tab: score card (big number + grade + deduction breakdown), lifecycle breakdown stats, cleanup plan viewer with ⧉ Copy.
- **CSV** — `/api/export?format=csv` → `flagscope-lifecycle.csv` (flag, used/declared, sources, owner, expiry, defaults, status, findings).

### 2.3 ErrorAtlas (3107) — API error contract
- **Engine** — new `src/engine/contract.ts`:
  - `GET /api/contract` → `{ meta, totals, byStatus: [{ status, codes }], unmapped, openapi: { responses: { "<status>": { description, x-error-codes } } }, markdown }`
  - Human contract (markdown tables per HTTP status) + machine fragment (OpenAPI `responses` map) in one deterministic artifact.
- **CLI** — `erroratlas contract [dir] --format md|openapi|json --out <file>`.
- **UI** — new **Contract** tab: status distribution chips, per-status tables, unmapped warnings, contract markdown viewer with ⧉ Copy.
- **CSV** — `/api/export?format=csv` → `erroratlas-registry.csv` (code, registered, message, http status, severity, registered-in, used-in, status, findings).

### 2.4 TimeCop (3108) — Zone matrix & migration checklist
- **Engine** — new `src/engine/zones.ts` + `src/engine/migration.ts`:
  - `GET /api/zones` → `{ meta, sampleUtcIso, totals, zones: [{ zone, valid, occurrences, files, offsetMinutes, offsetLabel, sampleLocalIso }], advice }`
    - Resolves every tz literal found in the current scan target (lightweight re-walk using the existing walker + surface scanner); offsets sampled at `generatedAt` via `Intl` (no new deps).
  - `GET /api/migration` → `{ markdown, totals: { moment, legacyGetYear, hotspots, findingsTotal }, checklist }` — T008 → moment / `getYear` replacement checklist + highest-risk files + verification steps.
- **CLI** — `timecop zones [dir] --json` · `timecop migration [dir] --out <file>`.
- **UI** — new **Toolkit** tab: zone matrix table (zone, valid, occurrences, UTC offset, files) + legacy-migration checklist viewer with ⧉ Copy.
- **CSV** — `/api/export?format=csv` → `timecop-findings.csv` (code, severity, title, file, line, message, fix).

---

## 3. Cross-cutting additions (all four tools)

- `GET /api/export?format=csv` branch (JSON/MD behavior byte-identical to v0.1.0) + `⬇ CSV` button in each UI toolbar.
- `/api` 404 hint strings extended with the new routes.
- Version bump `0.1.0 → 0.2.0` (package.json + static UI version strings); version badge stays dynamic.
- `docs/DOCS.md`: CLI reference row, HTTP API row, Web UI guide paragraph, CLI⇄UI parity row, and a closing **“What's new in v0.2.0”** section per tool.
- `README.md`: features list + CLI table rows.

## 4. Non-goals (won't change)

- No new runtime dependencies, no build step, no test framework, no CDNs.
- No changes to scan rules, fixtures, or golden constants — `demo` golden stays green.
- No disk persistence (history stays in-memory by design).
- Zero changes to the hub and the first four tools.

## 5. Verification plan

1. `bun run typecheck` + `bun run demo` (golden) per tool.
2. `curl` every new endpoint on 127.0.0.1:3105–3108 (tsx watch hot-reloads).
3. Browser walkthrough of each new UI tab (Timeline / Cleanup / Contract / Toolkit) + CSV button.
4. Confirm first four tools + hub still healthy; check `dev.log`.
