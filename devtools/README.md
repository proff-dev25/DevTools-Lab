# 🧰 DevTools Lab — Independent OSS Tools by Anik Paul

A lab of **100% independent, production-stress developer tools**. Every folder here is a
standalone, repo-ready open-source project: its own `package.json`, dependencies, `tsconfig`,
LICENSE, CI workflow, docs, CLI, and workspace UI.

> **Independence guarantee:** no shared code, no cross-imports, no shared config between
> projects. Small helpers (like the markdown renderer) are intentionally duplicated per
> project so each folder can be copied out and pushed to GitHub as its own repository
> with zero changes.


> **Hub Docs tab:** http://localhost:3000 → click **Docs** (loads [`docs/DOCS.md`](./docs/DOCS.md) via `/api/docs`) — same pattern as each tool’s Docs tab.  
> **Full lab guide:** [`docs/DOCS.md`](./docs/DOCS.md) · **Portfolio / plan (local):** [`../docs/portfolio.md`](../docs/portfolio.md) · [`../docs/project-plan.md`](../docs/project-plan.md)

## The tools

| Project | Port | One-liner | Docs |
|---|---|---|---|
| **EnvLedger** | `3101` | Env-var contract auditor — code usage ⇄ .env ⇄ compose ⇄ CI drift matrix + Zod codegen | `envledger/docs/DOCS.md` |
| **PageProof** | `3102` | Pagination correctness prover — catches skipped/duplicated rows under concurrent mutation | `pageproof/docs/DOCS.md` |
| **QueueLens** | `3103` | Static + runtime auditor for BullMQ/RabbitMQ topologies — orphans, black holes, poison jobs | `queuelens/docs/DOCS.md` |
| **RaceBench** | `3104` | Automated concurrency property tests — fire 50 parallel requests, check your invariants | `racebench/docs/DOCS.md` |
| **CronAtlas** | `3105` | Repo-wide schedule census & auditor — invalid crons, duplicates, hot loops, DST risks | `cronatlas/docs/DOCS.md` |
| **FlagScope** | `3106` | Feature-flag debt auditor — ghost & stale flags, missing owners, nested-flag explosions | `flagscope/docs/DOCS.md` |
| **ErrorAtlas** | `3107` | Versioned error-code registry — unregistered codes, dead entries, drift gated in CI | `erroratlas/docs/DOCS.md` |
| **TimeCop** | `3108` | Time & timezone correctness auditor — DST off-by-ones, locale drift, unsafe date parsing | `timecop/docs/DOCS.md` |
| **FlakeGuard** | `3109` | Flaky-test quarantine & scoring — statistical scores, auto-quarantine, CODEOWNERS routing | `flakeguard/docs/DOCS.md` |
| **BackfillKit** | `3110` | Resumable, chunked data backfills — dry-run diffs, checkpoints, throttle, live progress | `backfillkit/docs/DOCS.md` |
| **SocketProof** | `3111` | Record, replay & chaos-test WebSocket contracts — schema inference, dupes, reconnect storms | `socketproof/docs/DOCS.md` |
| **MigrationRehearsal** | `3114` | Rehearse DB migrations on prod-shape stats — lock windows, dangerous ops, downtime gate | `migrationrehearsal/docs/DOCS.md` |

> Ports `3112`/`3113` are reserved for the PageProof / RaceBench fixture servers.

## Run everything (local convenience)

```bash
bash start-all.sh    # installs deps if missing + starts all 12 servers (logs in /tmp/<tool>.log)
bash stop-all.sh     # stops all 12
```

Uses `bun` when available; otherwise `npm install` + `npx tsx`.

Hub (Next.js status board) in the repo root:

```bash
cd ..                # open-src root
npm install
npm run dev          # http://localhost:3000 — Live/Offline strip + iframes to :3101–3114
```

## Run one project (the OSS way)

```bash
cd envledger         # or any of: pageproof / queuelens / racebench / cronatlas / flagscope /
                     # erroratlas / timecop / flakeguard / backfillkit / socketproof / migrationrehearsal
npm install          # or: bun install
npm run demo         # CLI demo against the planted-bug fixture
npm run dev          # workspace UI + HTTP API (default port shown in the table)
npm run typecheck    # strict typecheck
```

Each project's `docs/DOCS.md` documents purpose, architecture, CLI reference, HTTP API,
UI guide, CLI⇄UI parity table, and how it helps engineers — also rendered inside each
tool's UI under the **Docs** tab.

## Common blueprint (applied identically in every project)

```
engine/  → pure deterministic TS core (same input ⇒ same findings)
cli/     → thin Commander wrapper over the engine
server/  → Express: serves the engine over HTTP + the static UI
ui/      → vanilla HTML/CSS/JS dashboard (no frameworks, no build step, no CDNs)
fixtures/→ deliberately-broken demo apps that prove every rule catches its bug
docs/    → DOCS.md + README + LICENSE (MIT) + GitHub Actions CI
```

## Lab Docs (UI Docs tab)

Same pattern as each of the **12 tools**:

| Surface | What loads |
|---------|------------|
| **Hub** http://localhost:3000 → **Docs** tab | `devtools/docs/DOCS.md` via hub `GET /api/docs` |
| **Each tool** UI → **Docs** tab | that tool’s `docs/DOCS.md` via tool `GET /api/docs` |

Full lab guide (architecture, fixture vs any-path, FAQ): [`docs/DOCS.md`](./docs/DOCS.md).

## 5. Fixture demo vs scan any real project

This is the most important contract in the lab.

| Mode | Command / UI | Target | Findings |
|------|----------------|--------|----------|
| **Golden demo** | `npm run demo` · `bash verify-all.sh` | Bundled `fixtures/` only | Must match documented golden counts; **exit 1 on mismatch** |
| **Real folder audit** | `npm run cli -- scan /abs/path` · UI “Analyze any project” | **Any** project folder you pass | **Computed** by walking that tree — not hardcoded |
| **Live prove** | PageProof / RaceBench / SocketProof configs | Running HTTP or WebSocket | Live property / chaos results |
| **Ops inputs** | FlakeGuard CI JSON · BackfillKit dataset · Migration SQL+`tables.json` | Those artifacts | Domain-specific reports |

**Hardcoded fixtures = proof the rules work.**  
**Hardcoded findings for every project = not how these tools work.**

---

## Lab quality contract (golden gates)

1. Planted bugs in `fixtures/` map **1:1** to documented rule IDs.  
2. `npm run demo` verifies golden counts — **exit 1 on mismatch**.  
3. Marketing one-liners stay honest about static vs live vs ops.  
4. CI gates remain CLI (`audit` / `gate` / `check`); UI is for exploration.  
5. When the engine changes, update fixture + GOLDEN + that tool’s DOCS together.

---

## Hub notes

| Piece | Detail |
|-------|--------|
| Entry | repo root `src/app/page.tsx` — **Tools \| Docs** tabs (like each tool UI) |
| Health | `GET /api/health?XTransformPort=<port>` — allowlist 3101–3111, 3114 |
| Lab Docs | `GET /api/docs` → renders `devtools/docs/DOCS.md` |
| Preview | iframe `http://127.0.0.1:<port>/` |
| Prisma SQLite | Hub template only — **unused by the twelve tools** |

## Deploy (deferred)

Free-forever hosting (Vercel hub + Neon if needed) is **intentionally deferred** until this quality contract stays green. The lab is designed as **local multi-process tools** (ports 3101–3114). Ship individually from each tool folder when publishing to GitHub.

## License

MIT — each project under `devtools/<name>/` carries its own LICENSE.
