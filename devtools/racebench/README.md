# RaceBench

[![CI](https://img.shields.io/badge/CI-github--actions-1e2936?labelColor=0a0f16)](#)
[![license](https://img.shields.io/badge/license-MIT-f43f5e?labelColor=0a0f16)](LICENSE)
[![node](https://img.shields.io/badge/node-%E2%89%A520-10b981?labelColor=0a0f16)](#)
[![bun](https://img.shields.io/badge/bun-friendly-f43f5e?labelColor=0a0f16)](#)

**Fire 50 identical requests at your endpoint. Watch what survives.**

RaceBench runs declarative concurrency property tests against a live REST API:
fire N parallel requests (double-submits), then verify state invariants —
`exact-count`, `at-most`, `monotonic`, `uniqueness`. Lost updates and oversells
are pinpointed with per-request timelines. Buggy read-modify-write endpoints
FAIL; atomic endpoints PASS. CLI and web UI at parity.

## Why

Single-request test suites cannot see concurrency bugs. `const c = state.counter;
await sleep(5); state.counter = c + 1;` returns `200 OK` every time and still
loses 49 of 50 parallel updates. RaceBench turns that failure mode into a
property: *"the counter must equal the number of 2xx responses"* — and fails
with a diagnosis.

## Quickstart

```bash
bun install
bun run demo          # spawns the demo fixture, runs the suite, exits 0
bun run dev:fixture   # (optional) keep fixture running yourself
bun run dev           # web UI + API on http://localhost:3104
```

CLI:

```bash
bun run cli -- run --config demo            # exit 1 if any invariant fails
bun run cli -- run --config demo --json     # machine-readable RunReport
bun run cli -- scenarios demo               # list scenarios + invariants
```

## Expected demo outcome (golden)

The bundled fixture (`fixtures/demo-races/server.ts`, port 3113) plants two
race bugs next to two correct implementations. Deterministic result:

| Scenario                                          | Result | Why                                    |
| ------------------------------------------------- | ------ | -------------------------------------- |
| counter: parallel increments are not lost         | ✗ FAIL | read-modify-write across `await` loses most of 50 updates |
| counter: atomic increments preserve every update  | ✓ PASS | synchronous `+= 1`, nothing lost      |
| coupon: limited stock cannot be oversold          | ✗ FAIL | check-then-act: ~all 25 requests succeed with stock 1     |
| coupon: atomic reserve never oversells            | ✓ PASS | sync check + decrement, exactly 1 2xx |

So the demo prints **`2 pass · 2 fail (expected demo outcome)`** and exits 0 —
that is the proof RaceBench works. `racebench run` against your own API exits
1 when an invariant actually fails.

## Docs

Full documentation — scenario spec reference, invariant table, architecture,
HTTP API, UI guide, writing scenarios for your API — lives in
[docs/DOCS.md](docs/DOCS.md) and is served at `/api/docs` and the Docs tab.

## License

MIT © 2026 Anik Paul — see [LICENSE](LICENSE).
