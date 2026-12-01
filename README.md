# DevTools Lab

**Anik Paul** · Twelve independent, production-stress developer tools + a Next.js hub.

One platform entry (`/`) shows Live/Offline status for every tool and embeds each vanilla dashboard in a tabbed iframe viewer. Every package under [`devtools/`](./devtools/) is a **standalone OSS product**: its own `package.json`, `src/engine`, Commander CLI, Express server, static UI, planted-bug fixtures, and authoritative [`docs/DOCS.md`](./devtools/envledger/docs/DOCS.md) (pattern repeated per tool). Copy one folder out and publish it as its own repository — **no shared code** between tools.

> **Lab contract (golden gates, ports, fixture vs any-path):** [`devtools/README.md`](./devtools/README.md)  
> **Local study docs (gitignored):** [`docs/portfolio.md`](./docs/portfolio.md) · [`docs/project-plan.md`](./docs/project-plan.md)

---

## What this is

DevTools Lab is not a single “devtools dashboard” with canned findings. It is **twelve engines** that each:

1. Walk or probe a **real target** (folder path, HTTP API, WebSocket, JSONL file, SQL migration folder).  
2. Emit **severity-scored findings** with stable rule IDs (`E001`, `PP-003`, `Q001`, `RB-002`, `M007`, …).  
3. Ship a **fixture** with planted bugs so `npm run demo` fails loudly if the engine drifts.  
4. Expose the **same engine** to CLI and UI — parity documented in each DOCS file.

The **hub** is glue: health strip, marketing narrative, iframe previews. It does not run audits itself.

---

## Tool families

| Family | Tools | What they do |
|--------|-------|----------------|
| **Static repo auditors** | EnvLedger, QueueLens, CronAtlas, FlagScope, ErrorAtlas, TimeCop | Regex/heuristic walks; baselines; CI `audit` gates; honest “not an LSP” limits |
| **Live provers** | PageProof, RaceBench, SocketProof | HTTP pagination invariants, parallel HTTP races, WS record/replay/chaos |
| **Ops kits** | FlakeGuard, BackfillKit, MigrationRehearsal | CI flake quarantine, checkpointed JSONL backfills, static SQL migration cost gate |

---

## Ports & rule catalogs (quick reference)

| Tool | Port | Rules |
|------|------|-------|
| [EnvLedger](./devtools/envledger/) | 3101 | E001–E006 |
| [PageProof](./devtools/pageproof/) | 3102 | PP-001–PP-010 |
| [QueueLens](./devtools/queuelens/) | 3103 | Q001–Q008 |
| [RaceBench](./devtools/racebench/) | 3104 | RB-001/002/003 + exact-count · at-most · monotonic · uniqueness |
| [CronAtlas](./devtools/cronatlas/) | 3105 | C001–C006 |
| [FlagScope](./devtools/flagscope/) | 3106 | F001–F006 |
| [ErrorAtlas](./devtools/erroratlas/) | 3107 | A001–A006 |
| [TimeCop](./devtools/timecop/) | 3108 | T001–T008 |
| [FlakeGuard](./devtools/flakeguard/) | 3109 | F001–F006 |
| [BackfillKit](./devtools/backfillkit/) | 3110 | B001–B005 |
| [SocketProof](./devtools/socketproof/) | 3111 | SF / SC / SP / G (e.g. SF001, SC004, G001–G003) |
| [MigrationRehearsal](./devtools/migrationrehearsal/) | 3114 | M001–M008 |

Fixture servers for PageProof/RaceBench demos use **3112** / **3113** (not listed on the hub strip).

---

## How to run

### 1. Hub only (status board)

```bash
cd open-src
npm install
npm run dev
# → http://localhost:3000
```

The status strip polls `GET /api/health?XTransformPort=<port>` (server-side proxy to `127.0.0.1`). Tools show **Offline** until their Express processes are running.

### 2. Full local lab (recommended demo)

```bash
# Terminal A — all twelve tool servers (logs: /tmp/<tool>.log)
cd open-src/devtools
bash start-all.sh

# Terminal B — hub
cd open-src
npm run dev
# → http://localhost:3000 — cards should flip Live as health succeeds
```

Stop tools: `cd devtools && bash stop-all.sh`

### 3. Golden regression (CI-shaped)

```bash
cd open-src/devtools
bash verify-all.sh
# Exit 1 if any tool's npm run demo drifts from documented golden counts
```

### 4. One tool (OSS workflow)

```bash
cd open-src/devtools/envledger   # or any tool folder
npm install
npm run demo            # fixture golden gate — exit 1 on mismatch
npm run dev             # UI + API — e.g. http://127.0.0.1:3101
npm run typecheck
```

Uses `tsx` by default; `start-all.sh` prefers **Bun** when installed.

### 5. Scan / prove a real project (not the fixture)

**Static auditors** — pass any directory:

```bash
cd open-src/devtools/envledger
npm run cli -- scan "/absolute/path/to/your/app"

cd ../queuelens
npm run cli -- scan "/absolute/path/to/your/app"

cd ../migrationrehearsal
npm run cli -- rehearse "/absolute/path/to/migrations"
```

Or use each tool’s UI: **“Analyze any project”** / target path field — same engine as CLI.

**Live provers** need a running HTTP/WebSocket target and config:

- **PageProof** — `probe` / `run` against your paginated API (see [pageproof/docs/DOCS.md](./devtools/pageproof/docs/DOCS.md)).  
- **RaceBench** — YAML scenarios + `run` (see [racebench/docs/DOCS.md](./devtools/racebench/docs/DOCS.md)).  
- **SocketProof** — `record`, `check`, `chaos`, `scenarios` with `--url ws://…` or `--demo` (see [socketproof/docs/DOCS.md](./devtools/socketproof/docs/DOCS.md)).

Findings for real targets are **computed**. Golden expected counts apply **only** to bundled `fixtures/`.

---

## Documentation map

| Document | Path |
|----------|------|
| Lab index + quality contract | [`devtools/README.md`](./devtools/README.md) |
| Portfolio narrative (local study) | [`docs/portfolio.md`](./docs/portfolio.md) |
| Project plan & study guide (local) | [`docs/project-plan.md`](./docs/project-plan.md) |
| EnvLedger | [`devtools/envledger/README.md`](./devtools/envledger/README.md) · [`devtools/envledger/docs/DOCS.md`](./devtools/envledger/docs/DOCS.md) |
| PageProof | [`devtools/pageproof/README.md`](./devtools/pageproof/README.md) · [`devtools/pageproof/docs/DOCS.md`](./devtools/pageproof/docs/DOCS.md) |
| QueueLens | [`devtools/queuelens/README.md`](./devtools/queuelens/README.md) · [`devtools/queuelens/docs/DOCS.md`](./devtools/queuelens/docs/DOCS.md) |
| RaceBench | [`devtools/racebench/README.md`](./devtools/racebench/README.md) · [`devtools/racebench/docs/DOCS.md`](./devtools/racebench/docs/DOCS.md) |
| CronAtlas | [`devtools/cronatlas/README.md`](./devtools/cronatlas/README.md) · [`devtools/cronatlas/docs/DOCS.md`](./devtools/cronatlas/docs/DOCS.md) |
| FlagScope | [`devtools/flagscope/README.md`](./devtools/flagscope/README.md) · [`devtools/flagscope/docs/DOCS.md`](./devtools/flagscope/docs/DOCS.md) |
| ErrorAtlas | [`devtools/erroratlas/README.md`](./devtools/erroratlas/README.md) · [`devtools/erroratlas/docs/DOCS.md`](./devtools/erroratlas/docs/DOCS.md) |
| TimeCop | [`devtools/timecop/README.md`](./devtools/timecop/README.md) · [`devtools/timecop/docs/DOCS.md`](./devtools/timecop/docs/DOCS.md) |
| FlakeGuard | [`devtools/flakeguard/README.md`](./devtools/flakeguard/README.md) · [`devtools/flakeguard/docs/DOCS.md`](./devtools/flakeguard/docs/DOCS.md) |
| BackfillKit | [`devtools/backfillkit/README.md`](./devtools/backfillkit/README.md) · [`devtools/backfillkit/docs/DOCS.md`](./devtools/backfillkit/docs/DOCS.md) |
| SocketProof | [`devtools/socketproof/README.md`](./devtools/socketproof/README.md) · [`devtools/socketproof/docs/DOCS.md`](./devtools/socketproof/docs/DOCS.md) |
| MigrationRehearsal | [`devtools/migrationrehearsal/README.md`](./devtools/migrationrehearsal/README.md) · [`devtools/migrationrehearsal/docs/DOCS.md`](./devtools/migrationrehearsal/docs/DOCS.md) |

Each tool UI also renders its **Docs** tab from `docs/DOCS.md` — use the hub iframe or open the tool port directly.

---

## Hub architecture (short)

| Piece | Location | Role |
|-------|----------|------|
| Tool cards + strip | `src/app/page.tsx` | 12 tools, accents, 20s health poll |
| Health proxy | `src/app/api/health/route.ts` | Allowlist 3101–3111 + 3114 → upstream `/api/health` |
| Embedded viewer | `src/app/page.tsx` | Tabbed iframes to `http://127.0.0.1:<port>/` |

**Live** on the hub means the tool’s Express `/api/health` responded — not that your production repo was scanned.

---

## Quality contract (summary)

1. Fixture bugs map to documented rule IDs.  
2. `npm run demo` exits **1** on golden mismatch.  
3. README/DOCS describe what the engine actually does (static vs live vs file-backed).  
4. CLI `audit` / `gate` / `check` paths own CI exit codes.  
5. DOCS golden numbers match the last green `verify-all.sh`.

---

## Runtime artifacts (keep local)

| Path | Tool |
|------|------|
| `devtools/backfillkit/data/` | Ledgers, checkpoints, outputs |
| `devtools/socketproof/data/` | Traces, golden baselines |

Both are **gitignored** inside the tool folders. Do not commit production backfill sources or recorded WS traces with secrets.

---

## Stack

| Layer | Technologies |
|-------|----------------|
| **Hub** | Next.js 16, React 19, TypeScript, Tailwind 4, shadcn/Radix, Lucide |
| **Hub DB** | Prisma SQLite template — **unused** by the 12 tools |
| **Each tool** | TypeScript, Express, Commander, vanilla HTML/CSS/JS UI, `tsx` |
| **CI** | Per-tool GitHub Actions running `npm run demo` |

The hub `package.json` may still list template dependencies (`next-auth`, `next-intl`, etc.) not wired into the lab product.

---

## Deploy

**Intentionally deferred** until the lab stays green under `verify-all.sh`. The design target is **local multi-process** tooling (ports 3101–3114), not a hosted “scan my repo in the cloud” SaaS. Ship tools individually from their folders when publishing to GitHub.

See [`devtools/README.md` — Deploy note](./devtools/README.md).

---

## Interview / study path

1. Read [`docs/portfolio.md`](./docs/portfolio.md) — narrative, limits, demo script.  
2. Read [`docs/project-plan.md`](./docs/project-plan.md) — architecture, per-tool table, runbook.  
3. Run `verify-all.sh` once locally.  
4. Pick one static auditor (EnvLedger) and one live prover (RaceBench or SocketProof) and read their DOCS end-to-end.

---

## License

Each tool under `devtools/*` is **MIT** unless otherwise noted in its `LICENSE`. The hub is packaged as a private lab template around those OSS cores.

---

*DevTools Lab — Production-stress tools for engineers.*