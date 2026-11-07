# 🧰 DevTools Lab — Independent OSS Tools by Anik Paul

A lab of **100% independent, production-stress developer tools**. Every folder here is a
standalone, repo-ready open-source project: its own `package.json`, dependencies, `tsconfig`,
LICENSE, CI workflow, docs, CLI, and workspace UI.

> **Independence guarantee:** no shared code, no cross-imports, no shared config between
> projects. Small helpers (like the markdown renderer) are intentionally duplicated per
> project so each folder can be copied out and pushed to GitHub as its own repository
> with zero changes.

## The tools

| Project | Port | One-liner | Docs |
|---|---|---|---|
| **EnvLedger** | `3101` | Env-var contract auditor — code usage ⇄ .env ⇄ compose ⇄ CI drift matrix + Zod codegen | `envledger/docs/DOCS.md` |
| **PageProof** | `3102` | Pagination correctness prover — catches skipped/duplicated rows under concurrent mutation | `pageproof/docs/DOCS.md` |
| **QueueLens** | `3103` | Static + runtime auditor for BullMQ/RabbitMQ topologies — orphans, black holes, poison jobs | `queuelens/docs/DOCS.md` |
| **RaceBench** | `3104` | Automated concurrency property tests — fire 50 parallel requests, check your invariants | `racebench/docs/DOCS.md` |

## Run everything (sandbox convenience)

```bash
bash start-all.sh    # installs deps if missing + starts all 4 servers (logs in /tmp/<tool>.log)
bash stop-all.sh     # stops all 4
```

## Run one project (the OSS way)

```bash
cd envledger         # or pageproof / queuelens / racebench
bun install
bun run demo         # CLI demo against the planted-bug fixture
bun run dev          # workspace UI + HTTP API (default port shown in the table)
bun run typecheck    # strict typecheck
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
