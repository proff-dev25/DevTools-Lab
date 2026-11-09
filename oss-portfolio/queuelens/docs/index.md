# QueueLens — Documentation

## Purpose

Queues move money, emails, invoices and reports — yet the topology around them (who publishes, who
consumes, what happens on failure) lives only in tribal memory. QueueLens makes it mechanical: one
deterministic engine scans the repo, draws the publish ⇄ consume topology, and audits it with 10
rules. The result is a PR gate that catches dead flows, crash-prone workers, retry storms and cron
pileups **before production does**.

**This project helps developers/engineers during development by:**

1. **Killing dead flows early** — orphan consumers and black-hole producers surface in CI, not in
   "why is this queue 4M messages long?" incidents.
2. **Preventing process crashes** — a BullMQ worker without an `error` listener can take down the
   Node process (documented BullMQ behavior); QL004 makes that a red gate.
3. **Enforcing retry hygiene** — unbounded retries without backoff amplify outages; QL005+QL006
   turn review folklore into automated checks.
4. **Stopping cron pileups** — two repeatables firing at the same minute double-process or DDoS
   your own database; the 7-day overlap simulation catches it.
5. **Onboarding maps** — the DOT/SVG graph is the architecture diagram that never goes stale.

## How to run

Prerequisites: Node ≥ 20 or Bun ≥ 1.3. Redis only needed for the live probe.

```bash
git clone https://github.com/queuelens/queuelens && cd queuelens
bun install

# Demo against the bundled broken fixture
bun packages/cli/src/index.ts scan fixtures/demo-app

# On your own repo
bun packages/cli/src/index.ts scan /path/to/repo
bun packages/cli/src/index.ts audit /path/to/repo --fail-on error
bun packages/cli/src/index.ts graph /path/to/repo --format dot --out topology.dot

# Live BullMQ stats joined with the static graph
bun packages/cli/src/index.ts probe --redis redis://localhost:6379 --dir /path/to/repo
```

UI dashboard: `cd packages/ui && bun run dev` → http://localhost:3203. Load the bundled report or
paste your own `scan --json` output — the UI is a pure viewer.

## How it works

```
   scanTopology(dir)                      (ts-morph)
   ├─ BullMQ: new Queue / new Worker / queue.add / addBulk / worker.on
   │   opts resolved: attempts, backoff, repeat.pattern, jobId, removeOn*
   ├─ RabbitMQ: assertQueue / assertExchange / bindQueue / publish / consume / prefetch
   └─ name resolution: string literals + same-file `const NAME = '…'` aliases
            ▼
      TopologyGraph { nodes, workers, producers, bindings, prefetchScopes }
            ▼
      applyRules(graph)          (pure, 10 rules)
      ├─ graph reasoning: inbound/outbound edges per queue
      ├─ Levenshtein typo detection (≤ 2)
      └─ cron overlap: expandCronMinutes() over a FIXED 7-day UTC window
            ▼
      Report → JSON | SARIF 2.1.0 | ANSI tables | Graphviz DOT
```

- **Engine purity**: no clocks (the cron window is pinned to `2025-01-06 UTC`), no randomness, all
  lists sorted → byte-identical reports (verified with `cmp`).
- **Deterministic cron simulation**: every pattern expands to a set of epoch-minutes inside the
  fixed window; pairwise intersections yield `QL008` with the first overlap timestamp.
- **Live probe**: `ioredis` is imported lazily inside `probe` only; SCAN `bull:*:meta` → queue
  names → LLEN/ZCARD counters per queue. Unreachable Redis → clean exit code 2 with a fix hint.

## Features

- Static topology graph for BullMQ + amqplib (JSON / Graphviz DOT / interactive SVG UI)
- 10-rule engine (QL001–QL010) with severities, actionable fix recipes and docs links
- Deterministic 7-day cron pileup simulation
- Live Redis probe joining BullMQ stats with the static topology
- SARIF 2.1.0, canonical JSON, human tables
- Baselines (`--baseline`, `--update-baseline`) for legacy repos
- Exit-code fail gate + composite GitHub Action
- Next.js dashboard (Topology / Findings / Live / Docs) fed by engine JSON

## CLI reference (summary)

| Command | Purpose | Exit codes |
|---|---|---|
| `scan [dir]` | topology + findings | 0 |
| `graph [dir] --format json\|dot` | export the topology | 0 · 2 bad format |
| `audit [dir] --fail-on <level>` | CI gate | 0 · 1 · 2 |
| `probe --redis <url>` | live stats joined with static graph | 0 · 2 |

Full reference: [docs/cli.md](cli.md).

## CI integration

```yaml
name: queue-topology
on: [pull_request]
jobs:
  queuelens:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: oven-sh/setup-bun@v2
      - run: bun install
      - run: bun packages/cli/src/index.ts audit . --fail-on error
```

Legacy repo? `audit --update-baseline --baseline queuelens.baseline.json`, commit the file — only
new debt fails.

## FAQ

**Does it connect to my queues?** Only `probe` does (read-only Redis SCAN/LLEN/ZCARD). `scan` and
`audit` are fully static.

**Monorepo?** Scan each service, or the root — the file globs cover nested sources. Producer and
consumer living in different folders of the same scan are connected in one graph.

**Producer/consumer in different repos?** The QL001/QL002 pair fires by design — document the
cross-repo producer with a baseline entry or an explicit allowlist (v1).
