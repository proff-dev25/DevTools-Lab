# DevTools Lab — twelve independent production-stress tools + one hub

> Every tool is a full OSS product: its own engine, CLI, Express API, vanilla UI, planted-bug fixtures, and Docs tab. The hub on port **3000** only shows Live/Offline health and embeds those UIs — it does not own the findings.

## 1. What is DevTools Lab?

DevTools Lab is a **multi-package OSS lab** by Anik Paul. It is not one monorepo library that prints canned numbers. It is twelve standalone packages under `devtools/<name>/`, plus a Next.js hub at the repo root:

- **Hub** (`open-src/`, port **3000**) — sticky **Tools | Docs** chrome, Live/Offline strip, card grid, iframe previews, and this Docs page (`GET /api/docs`).
- **Twelve tools** (ports **3101–3111** + **3114**) — each a complete product: TypeScript engine · Commander CLI · Express server · vanilla HTML/CSS/JS UI · fixtures · `docs/DOCS.md`.
- **Independence guarantee** — no shared code, no cross-imports, no shared config between tools. Copy one folder out and publish it as its own GitHub repo with zero changes.

Each tool **computes** findings from a target you give it (a folder path, a live HTTP/WS endpoint, CI logs, a JSONL dataset, or SQL + hand-authored table stats). The bundled fixtures exist only to prove the rules; they are not the only thing the tools can audit.

## 2. The problem

Most “devtools portfolio” demos fail the same way:

| Failure mode | Typical symptom | How this lab answers |
| --- | --- | --- |
| One fake dashboard | Hardcoded counts that never change | Twelve engines + golden fixtures that **fail CI** if counts drift |
| Shared spaghetti | You cannot open-source one tool without the whole monorepo | Independence guarantee — zero cross-imports |
| Pretty UI, no gate | Reviewers cannot wire anything into CI | Every tool ships CLI `audit` / `run` / `gate` / `check` with exit codes |
| Docs only in a README stub | Nobody knows how to point the tool at a real app | Lab Docs (this page) + each tool’s own Docs tab (`docs/DOCS.md`) |
| Fixture-only tools | “Demo works, real project is magic” | Fixture demos **and** documented any-path / live-target flows |

## 3. Features — hub ⇄ tools

| Feature | Hub (`:3000`) | Each tool (`:3101+`) |
| --- | --- | --- |
| Live / Offline health | Status strip + card badges | `GET /api/health` |
| Preview the UI | Embedded iframe viewer | Full UI at `http://127.0.0.1:<port>/` |
| Lab / product docs | **Docs** tab → this file | **Docs** tab → that tool’s `docs/DOCS.md` |
| Run a golden demo | — | `npm run demo` (exit 1 on golden mismatch) |
| Audit a real target | — | CLI path / UI “Analyze any project” / live config |
| CI gate | — | `audit` / `gate` / `check` with baselines where supported |

## 4. Architecture

```
open-src/
├── src/app/
│   ├── page.tsx              # Hub: Tools | Docs, Live strip, cards, iframes
│   ├── api/health/route.ts   # Proxies ?XTransformPort= → tool /api/health
│   └── api/docs/route.ts     # Serves this markdown + HTML for the Docs tab
├── docs/                     # portfolio.md + project-plan.md (local study)
└── devtools/
    ├── README.md             # Lab index (run scripts, ports, contract)
    ├── docs/DOCS.md          # THIS FILE — hub Docs tab
    ├── start-all.sh / stop-all.sh / verify-all.sh
    ├── envledger/            # :3101
    ├── pageproof/            # :3102
    ├── queuelens/            # :3103
    ├── racebench/            # :3104
    ├── cronatlas/            # :3105
    ├── flagscope/            # :3106
    ├── erroratlas/           # :3107
    ├── timecop/              # :3108
    ├── flakeguard/           # :3109
    ├── backfillkit/          # :3110
    ├── socketproof/          # :3111
    └── migrationrehearsal/   # :3114
```

Every tool folder has the same blueprint:

```
<tool>/
├── src/engine/     # pure deterministic core (same input ⇒ same findings)
├── src/cli/        # thin Commander wrapper
├── src/server/     # Express: /api/* + static UI
├── src/ui/         # vanilla SPA — no frameworks, no build step, no CDNs
├── fixtures/       # planted-bug demos for `npm run demo`
└── docs/DOCS.md    # authoritative product docs (Docs tab source)
```

Data flow:

```
Browser → Hub :3000
            ├─ GET /api/health?XTransformPort=3101 → http://127.0.0.1:3101/api/health
            ├─ GET /api/docs → renders this file in the Docs tab
            └─ iframe / Open UI → http://127.0.0.1:3101/

Each tool Express process
  → engine.scan(path) | run(target) | …
  → findings with stable rule IDs
  → CLI tables / JSON / exit codes
  → UI Dashboard · Findings · Docs · tool-specific tabs
```

**Hub Live only means health answered.** It does not mean an audit finished or findings are perfect.

## 5. The twelve tools

| Tool | Port | Family | What it does | Rule IDs | Deep docs |
| --- | --- | --- | --- | --- | --- |
| **EnvLedger** | 3101 | Static | Env usage ⇄ `.env` / compose / Dockerfile / CI drift matrix + Zod codegen | E001–E006 | `envledger/docs/DOCS.md` |
| **PageProof** | 3102 | Live | Prove pagination under concurrent mutation (offset vs cursor) | PP-001–PP-010 | `pageproof/docs/DOCS.md` |
| **QueueLens** | 3103 | Static (+ optional Redis) | BullMQ / AMQP topology rot — black holes, orphans, retry/DLQ debt | Q001–Q008 | `queuelens/docs/DOCS.md` |
| **RaceBench** | 3104 | Live | Parallel HTTP property tests (exact-count / at-most / uniqueness / monotonic) | RB invariants | `racebench/docs/DOCS.md` |
| **CronAtlas** | 3105 | Static | Repo-wide schedule census — invalid crons, duplicates, hot loops, DST risks | C001–C006 | `cronatlas/docs/DOCS.md` |
| **FlagScope** | 3106 | Static | Feature-flag debt — ghost / stale flags, missing owners, nested explosions | F001–F006 | `flagscope/docs/DOCS.md` |
| **ErrorAtlas** | 3107 | Static | Versioned error-code registry — unregistered codes, dead entries, drift | A001–A006 | `erroratlas/docs/DOCS.md` |
| **TimeCop** | 3108 | Static | Time & timezone correctness — DST off-by-ones, locale drift, unsafe parsing | T001–T008 | `timecop/docs/DOCS.md` |
| **FlakeGuard** | 3109 | Ops | Flaky-test quarantine & weighted scoring from CI history | F001–F006 | `flakeguard/docs/DOCS.md` |
| **BackfillKit** | 3110 | Ops | Resumable chunked JSONL backfills — dry-run, checkpoints, throttle | B001–B005 | `backfillkit/docs/DOCS.md` |
| **SocketProof** | 3111 | Live | Record / infer / chaos-test WebSocket JSON contracts | SF / SC / SP / G | `socketproof/docs/DOCS.md` |
| **MigrationRehearsal** | 3114 | Ops | Static SQL migration rehearsal on prod-shape stats — locks, dangerous ops, gate | M001–M008 | `migrationrehearsal/docs/DOCS.md` |

Reserved ports: **3112** PageProof fixture API · **3113** RaceBench fixture API.

Open a tool’s own Docs tab (or its `docs/DOCS.md`) for CLI flags, HTTP API, UI guide, finding tables, and scenarios. This lab page does not duplicate every flag.

## 6. Fixture demo vs scan any real project

This is the most important contract in the lab.

| Mode | How you run it | Target | What findings mean |
| --- | --- | --- | --- |
| **Golden demo** | `npm run demo` · `bash verify-all.sh` | Bundled `fixtures/` only | Must match documented golden counts — **exit 1 on mismatch** |
| **Real folder audit** | `npm run cli -- scan /abs/path` · UI **Analyze any project** | Any project folder you pass | **Computed** by walking that tree — not hardcoded |
| **Live prove** | PageProof / RaceBench / SocketProof configs | Running HTTP or WebSocket | Live property / chaos results |
| **Ops inputs** | FlakeGuard CI JSON · BackfillKit dataset · Migration SQL + `tables.json` | Those artifacts | Domain-specific reports |

Hardcoded fixtures prove the rules work. Hardcoded findings for every project are **not** how these tools work.

## 7. Quickstart (30 seconds)

### Hub + all twelve tools

```bash
# Terminal A — tools
cd open-src/devtools
bash start-all.sh          # :3101–3114  (logs in /tmp/<tool>.log)

# Terminal B — hub
cd open-src
npm install
npm run dev                # http://localhost:3000
```

Open http://localhost:3000 — cards flip to **Live** once health succeeds.  
Open a tool directly: http://127.0.0.1:3101 (EnvLedger), etc.  
Click **Docs** in the hub sticky header to read this page.

### One tool only

```bash
cd open-src/devtools/envledger
npm install
npm run demo               # fixture golden — must exit 0
npm run dev                # UI + API on :3101
```

### Verify every golden gate

```bash
cd open-src/devtools
bash verify-all.sh         # exit 1 if any tool drifts
```

### Audit a real app (example)

```bash
cd open-src/devtools/envledger
npm run cli -- scan "/absolute/path/to/your/app"

cd ../queuelens
npm run cli -- scan "/absolute/path/to/your/app"
```

Or paste the same path into that tool’s UI **Analyze any project** card. Live tools (PageProof, RaceBench, SocketProof) take a reachable URL / config instead of a folder walk.

## 8. Hub reference

| Piece | Detail |
| --- | --- |
| Entry | `src/app/page.tsx` — sticky **Tools \| Docs** (same chrome idea as each tool’s site-header tabs) |
| Docs tab | Renders this file via `GET /api/docs` (`markdown` + `html`) |
| Health | `GET /api/health?XTransformPort=<port>` — allowlist 3101–3111, 3114 |
| Preview | iframe `http://127.0.0.1:<port>/` |
| Prisma SQLite | Hub template leftover — **unused by the twelve tools** |
| Caddy | Optional sandbox gateway — **not required** for local Next + direct ports |

## 9. CLI ⇄ UI surfaces (lab-wide pattern)

| Surface | What you get |
| --- | --- |
| CLI | `scan` · `audit` · `baseline` · `demo` · tool-specific `run` / `gate` / `check` |
| UI | Dashboard · Findings · Docs · tool-specific tabs (Codegen, Probe, Run, …) |
| Docs tab | That package’s `docs/DOCS.md` via `GET /api/docs` |
| Exit codes | **0** ok · **1** gate / findings / golden mismatch · **2** usage error |

Exact commands, flags, and finding tables live in each tool’s Docs — open the tool UI’s **Docs** tab.

## 10. Quality contract (golden gates)

1. Planted bugs in `fixtures/` map **1:1** to documented rule IDs.
2. `npm run demo` verifies golden counts — **exit 1 on mismatch**.
3. Marketing one-liners stay honest about static vs live vs ops.
4. CI gates remain CLI (`audit` / `gate` / `check`); the UI is for exploration.
5. When the engine changes, update fixture + GOLDEN + that tool’s `docs/DOCS.md` together.

## 11. How it helps engineers — three concrete scenarios

### Scenario A — open-source one tool without the lab

You want EnvLedger on GitHub as its own repo. Copy `devtools/envledger/` — it already has `package.json`, engine, CLI, UI, fixtures, CI workflow, LICENSE, and Docs. No shared packages to untangle. That is the independence guarantee.

### Scenario B — prove the rules before you trust a real scan

Run `npm run demo` (or `bash verify-all.sh`). If golden counts drift, CI fails. Only after the fixture gate is green do you point the same engine at `/path/to/your/app` or a live URL. Fixtures are the proof; any-path is the product.

### Scenario C — wire a merge gate

Pick one tool. Add a CI step such as:

```yaml
- run: npm run cli -- audit . --max-severity high
```

(or that tool’s `gate` / `check`). First run may fail on known debt — generate a baseline where the tool supports it, commit the baseline, and from then on the gate only fails on **new** drift.

## 12. Runtime artifacts (do not commit)

| Path | What it is |
| --- | --- |
| `backfillkit/data/` | Shard `.jsonl` + ledgers from dry-run / run / demo |
| `socketproof/data/` | Recorded traces / golden promote outputs |

These are **outputs**, not source. Covered by per-tool `.gitignore`. Real inputs live under `fixtures/`.

## 13. Limitations (honest)

- Static auditors use **regex / heuristics** — not full language servers. Dynamic / computed access can be missed; each tool’s Docs lists the trade-offs.
- Live provers need a **reachable** target. Offline ports show Offline on the hub — that is expected until `start-all.sh` (or that tool’s `npm run dev`) is up.
- FlakeGuard needs **CI history**, not an app `src/` tree alone.
- BackfillKit is a **JSONL MVP**, not a SQL warehouse runner.
- MigrationRehearsal is a **static cost model**, not `EXPLAIN ANALYZE` on a live database.
- Hub **Live ≠ “audit finished successfully.”**

## 14. FAQ

**Where do findings come from on a real project?**  
The engine walks or probes the path / URL you pass. Fixtures are only for demos and golden gates.

**Why so many `.jsonl` under `backfillkit/data/`?**  
Those are run shards created by BackfillKit demos — ignore or delete them. Do not treat them as the scan target.

**Can I open-source only EnvLedger (or any one tool)?**  
Yes. Copy that folder. Independence guarantee.

**Which doc should I read first?**  
This page for the lab map → that tool’s Docs tab (`docs/DOCS.md`) for the product → optional `docs/portfolio.md` / `docs/project-plan.md` for study narrative.

**Does the hub Docs tab replace tool Docs?**  
No. This file is lab-level. Per-tool deep docs stay inside each package and render in that tool’s own Docs tab.

## 15. Contributing

```bash
cd open-src/devtools/<tool>
npm install
npm run demo          # must exit 0
npm run typecheck
# change engine → update fixtures + GOLDEN + docs/DOCS.md for THAT tool only
```

Do not add shared packages that break independence. Lab-level hub changes live under `src/app/` and `devtools/docs/DOCS.md`.

## 16. Deploy & license

Free-forever hosting (Vercel hub + Neon if needed) is **intentionally deferred** until `verify-all.sh` stays green. The lab is designed as **local multi-process** tools. Publish individual tools from their folders when ready.

Each tool ships **MIT** (`LICENSE` in its folder). Hub packaging follows the repo root.

---

MIT © Anik Paul — twelve tools · one hub · fixture truth + any-path scans.
