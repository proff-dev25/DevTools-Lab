# RaceBench — Documentation

## Purpose

Concurrency bugs are the most expensive bugs nobody tests for. They survive every sequential test
suite, code review, and dev-machine smoke test — then a flash sale or a double-click finds them.
RaceBench turns concurrency testing into **declarative property checks**: you describe a burst of
parallel requests and the invariant the system must satisfy afterwards; the engine fires the burst
and proves the property (or reports exactly which rows/ids/counters disagree).

**This project helps developers/engineers during development by:**

1. **Proving fixes fix** — after patching a race, re-run the scenario; PASS becomes your regression
   gate in CI.
2. **Catching double-spend shapes** — stale check-then-act logic (`if (balance >= amount)`) fails
   the `floor` invariant with the observed overdraft.
3. **Detecting lost updates** — `exact-count` compares settled state against the number of 2xx
   responses; silent lost writes become red findings.
4. **Auditing idempotency gaps** — every mutating endpoint without a guard (idempotency key,
   If-Match, upsert, transaction, row lock) is flagged as a lost-update candidate.
5. **Teaching interleavings** — the timeline scrubber shows *when* each request hit, making the race
   explainable to the whole team.

## How to run

Prerequisites: Node ≥ 20 or Bun ≥ 1.3; the target API must be reachable over HTTP.

```bash
git clone https://github.com/racebench/racebench && cd racebench
bun install

# Demo: bundled fixture with planted races (port 3102)
bun fixtures/demo-api/src/server.ts --port 3102 &
bun packages/cli/src/index.ts run --config racebench.scenarios.json
```

Write specs for your own API — `racebench init` writes a starter config:

```jsonc
{
  "baseUrl": "https://api.example.com",
  "scenarios": [
    {
      "name": "double-click-order",
      "setup": [{ "method": "POST", "path": "/__test__/reset" }],
      "burst": {
        "method": "POST",
        "path": "/v2/orders",
        "bodyTemplate": "{\"clientRequestId\":\"order-{{index}}\"}",
        "count": 50,
        "concurrency": 50
      },
      "invariants": [{ "type": "unique", "field": "orderId" }]
    }
  ]
}
```

Invariant types: `exact-count` (`getUrl` + `field`), `unique` (`field` read from burst bodies),
`monotonic` (`getUrl` + `field` as `"<arrayPath>.<itemField>"`), `floor` (`getUrl` + `field` + `min`).
All `getUrl` values resolve against `baseUrl` unless they are absolute.

UI dashboard: `cd packages/ui && bun run dev` → http://localhost:3204 — load the bundled sample or
paste your own `run --json` output.

## How it works

```
        ┌───────────────────────── runScenarios(file) ─────────────────────────────┐
  per scenario:
   ① setup requests (sequential)          POST /api/reset …
   ② burst (worker pool)                  50 requests, 50 lanes, as fast as possible
      records: index, status, offsetMs, durationMs, body(≤2KB)
   ③ invariant evaluation (pure)
      exact-count → RB001 · unique → RB002 · floor → RB003 · monotonic → RB004
   ④ context findings                     RB006 burst errors · RB007 no invariants
        └──────────────────────────────┬───────────────────────────────────────────┘
                                       ▼
                  Report → JSON | SARIF 2.1.0 | tables (+ timeline data for the UI)

  audit: ts-morph scan of routes (app.post/put/patch/delete, @Post/@Put/…)
         guard signals: idempotency-key · If-Match/ETag · ON CONFLICT/upsert ·
         $transaction/withTransaction · FOR UPDATE · advisory/redlock
         no signal → RB005 (warning)
```

- **Deterministic findings**: the bundled fixture uses capture-before-await planting — every burst
  request reads the same stale value before any write — so verdicts are identical across runs
  (verified 3×). Timing offsets vary; verdicts never.
- **Injectable HTTP**: the engine takes a `fetchImpl`; the CLI binds global `fetch` with timeouts.

## Features

- Declarative JSON scenario specs (setup → burst → invariants)
- Worker-pool burst runner with per-request timeline data
- 4 invariant types + context findings (RB001–RB007)
- Idempotency audit for Express/Nest-style routes (RB005)
- SARIF 2.1.0, canonical JSON, human tables
- Baselines (`--baseline`, `--update-baseline`), `--only`, `--fail-on` gate semantics
- Composite GitHub Action
- Timeline-scrubber dashboard (Scenarios / Timeline / Audit / Findings / Docs tabs)

## CLI reference (summary)

| Command | Purpose | Exit codes |
|---|---|---|
| `init` | starter scenario file | 0 |
| `list --config <f>` | scenario table | 0 · 2 |
| `run --config <f>` | fire bursts + evaluate invariants | 0 · 1 · 2 |
| `audit [dir]` | idempotency gap scan | 0 · 1 · 2 |

Full reference: [docs/cli.md](cli.md).

## How it helps during development (scenarios)

- **Double-submit coupon**: 50 parallel redemptions → 2xx=50, redeemedCount=1 → RB001. Fix with an
  atomic `UPDATE … SET redeemed_count = redeemed_count + 1` → re-run → PASS.
- **Duplicate receipts**: `unique` on `receiptId` fails with `"rc-1" ×50` → RB002. Fix: derive ids
  inside the insert transaction.
- **Overdraft**: `floor` fails with `balance: -200` → RB003. Fix: conditional
  `UPDATE … WHERE balance >= amount`.
- **Raced sequence**: `monotonic` on the event log fails with `#0:1 → #1:1` → RB004. Fix: DB
  sequence / INCR.

## FAQ

**Is the burst load-testing?** No — k6 measures throughput; RaceBench measures state invariants at
small counts (default 50). Numbers stay small so runs are fast and CI-friendly.

**Will it mutate my production data?** It runs whatever `setup` and `burst` you configure — point
it at staging, or provide reset endpoints like the fixture's `POST /api/reset`.

**Why did my correct endpoint fail exact-count?** If some burst requests return non-2xx, RB006
context fires — e.g. a 409 on conflict is *correct* behavior; write the invariant to match your
contract (e.g. floor/monotonic instead of exact-count).
