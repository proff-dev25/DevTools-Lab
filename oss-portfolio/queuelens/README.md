# QueueLens — queue topology auditor

![CI](https://github.com/queuelens/queuelens/actions/workflows/ci.yml/badge.svg)
![License](https://img.shields.io/badge/license-MIT-green.svg)
![Bun](https://img.shields.io/badge/runtime-bun%20%7C%20node%20%E2%89%A520-black)

> **Your queues are load-bearing infrastructure. Audit them like it.**

Every team adopting BullMQ/RabbitMQ accumulates invisible rot: consumers for queues nobody publishes
to, publishers with no consumer, workers without error handlers (a documented crash vector), jobs
with unbounded retries and no backoff, cron repeatables that pile up at the same minute. **Bull Board
shows the live UI but audits nothing.** QueueLens statically extracts the publish ⇄ consume topology
graph and runs a 10-rule audit — with SARIF, baselines, a CI gate, a Graphviz export, and a live
Redis probe for BullMQ stats.

## Features

- 🕸️ **Static topology extraction** (ts-morph): `new Queue`, `queue.add`, `addBulk`, `new Worker`,
  `worker.on` + amqplib `assertQueue/assertExchange/bindQueue/publish/consume` (same-file const aliases resolved)
- 🧠 **10-rule engine** (QL001–QL010): orphan consumers, black holes, missing `failed`/`error`
  handlers, unbounded retries, failed-job retention, non-idempotent repeatables, **cron pileups**
  (7-day deterministic overlap simulation), queue-name typos (Levenshtein ≤ 2), missing prefetch
- 📊 **Graph export**: JSON + Graphviz DOT
- 📡 **Live probe**: `probe --redis` joins BullMQ queue stats with the static graph (graceful error
  when Redis is unreachable)
- 📤 **SARIF 2.1.0**, JSON, human tables; **baselines**; exit-code **CI gate**; composite **GitHub Action**
- 🖥️ **Interactive SVG topology dashboard** (Next.js) that renders engine JSON

## Quickstart

```bash
bun install

# 1. Scan the bundled broken fixture
bun packages/cli/src/index.ts scan fixtures/demo-app

# 2. CI gate (fixture is deliberately broken → exit 1)
bun packages/cli/src/index.ts audit fixtures/demo-app --fail-on error; echo "exit=$?"

# 3. Export the whiteboard diagram
bun packages/cli/src/index.ts graph fixtures/demo-app --format dot

# 4. Live BullMQ stats (needs a Redis with BullMQ data)
bun packages/cli/src/index.ts probe --redis redis://localhost:6379

# 5. Scan your own repo
bun packages/cli/src/index.ts scan path/to/your/repo
```

## CLI ⇄ UI parity

| CLI | UI surface |
|---|---|
| `queuelens scan` | **Topology** tab — interactive SVG graph (publishers → queues → workers) |
| `queuelens audit --gate` | **Findings** tab — severity filters, fix recipes |
| `queuelens probe --redis` | **Live** tab — joined static + live stats |
| — | **Docs** tab |

## Rule pack

| ID | Severity | Catches |
|---|---|---|
| `QL001` | warning | worker/consume for a queue nothing publishes to |
| `QL002` | error | enqueue/publish with no consumer (black hole) |
| `QL003` | error | BullMQ worker without `.on('failed')` |
| `QL004` | error | BullMQ worker without `.on('error')` (process crash risk) |
| `QL005` | warning | attempts ≥ 3 without backoff |
| `QL006` | info | failed jobs retained forever (no removeOnFail) |
| `QL007` | warning | repeatable job without deterministic jobId |
| `QL008` | warning | repeatable patterns overlapping in a 7-day simulation |
| `QL009` | warning | queue-name typo (publish target near-matches a consumed queue) |
| `QL010` | info | RabbitMQ consumers without `channel.prefetch` |

## Docs

- [docs/index.md](docs/index.md) — purpose, how to run, how it works, how it helps developers, features
- [docs/architecture.md](docs/architecture.md) — engine purity, name resolution, cron simulation
- [docs/cli.md](docs/cli.md) — full command reference with exit codes
- [fixtures/demo-app/README.md](fixtures/demo-app/README.md) — planted bugs → rules (verified)

## License

MIT
