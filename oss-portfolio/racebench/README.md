# RaceBench — concurrency property testing for your API

![CI](https://github.com/racebench/racebench/actions/workflows/ci.yml/badge.svg)
![License](https://img.shields.io/badge/license-MIT-green.svg)
![Bun](https://img.shields.io/badge/runtime-bun%20%7C%20node%20%E2%89%A520-black)

> **Fire 50 identical requests at your endpoint. Watch what survives.**

Double-submit coupons, lost-update counters, duplicate orders on double-click, race-y
read-modify-write on profiles — every production system has these bugs and almost nobody tests for
them, because writing concurrency tests by hand is miserable. k6 measures throughput; RaceBench
measures **invariants**: describe the burst and the property once, and let the runner fire 50
parallel requests and prove the state contract holds (or show exactly how it broke).

## Features

- 🧾 **Declarative scenarios** — JSON spec: setup → burst → invariants, zero imperative test code
- 💥 **Parallel burst runner** — hand-rolled worker pool (`count` × `concurrency`), per-request
  timeline data (offset/duration/status) for the UI scrubber
- ✅ **4 invariant types**:
  - `exact-count` — settled state must equal the number of 2xx responses (lost-update detector)
  - `unique` — no duplicate identifiers across 2xx bodies (double-submit detector)
  - `monotonic` — sequences strictly increase (raced counter detector)
  - `floor` — state never drops below a bound (double-spend detector)
- 🔍 **Audit mode** — ts-morph scan flags mutating endpoints lacking idempotency keys, `If-Match`
  preconditions, upserts, transactions or row locks
- 🧠 **7 stable finding ids** (`RB001`–`RB007`) with evidence and fix recipes
- 📤 **SARIF 2.1.0**, JSON, human tables; **baselines**; exit-code **CI gate**; composite **GitHub Action**
- 🖥️ **Timeline-scrubber dashboard** (Next.js) that renders engine report JSON

## Quickstart

```bash
bun install

# 1. Start the bundled buggy fixture API (4 planted races + 2 positive controls)
bun fixtures/demo-api/src/server.ts --port 3102

# 2. Run the 6 scenarios — the planted bugs fail, the controls pass
bun packages/cli/src/index.ts run --config racebench.scenarios.json

# 3. Audit a repo for unguarded mutating endpoints
bun packages/cli/src/index.ts audit fixtures/demo-app

# 4. Write specs for your own API
bun packages/cli/src/index.ts init
# edit racebench.scenarios.json, then:
bun packages/cli/src/index.ts run --config racebench.scenarios.json
```

## CLI ⇄ UI parity

| CLI | UI surface |
|---|---|
| `racebench run` | **Scenarios** tab — PASS/FAIL cards with invariant evidence |
| report `burst[]` | **Timeline** tab — per-request bars + scrubber |
| `racebench audit` | **Audit** tab — guarded vs RB005 route table |
| `racebench run --json` | **Findings** tab |

## Scenario spec

```jsonc
{
  "baseUrl": "http://localhost:3102",
  "scenarios": [
    {
      "name": "coupon-redeem-lost-update",
      "setup": [{ "method": "POST", "path": "/api/reset" }],
      "burst": { "method": "POST", "path": "/api/coupon/redeem", "body": { "code": "SAVE20" }, "count": 50, "concurrency": 50 },
      "invariants": [{ "type": "exact-count", "getUrl": "/api/coupons/SAVE20", "field": "redeemedCount" }]
    }
  ]
}
```

`bodyTemplate` supports `{{index}}` for per-request payloads (clientRequestId-style uniqueness).

## Docs

- [docs/index.md](docs/index.md) — purpose, how to run, how it works, how it helps developers, features
- [docs/architecture.md](docs/architecture.md) — burst runner, invariants, audit signals
- [docs/cli.md](docs/cli.md) — full command reference with exit codes
- [fixtures/demo-api/README.md](fixtures/demo-api/README.md) — planted bugs → findings (verified)

## License

MIT
