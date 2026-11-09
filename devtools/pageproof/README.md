# PageProof

![version](https://img.shields.io/badge/version-0.1.0-8b5cf6)
![license](https://img.shields.io/badge/license-MIT-10b981)
![node](https://img.shields.io/badge/node-%3E%3D20-1e2936)
![bun](https://img.shields.io/badge/runtime-bun-f97316)

**Prove your cursor survives concurrent inserts. Most don't.**

PageProof runs pagination-correctness invariants against a live REST API — completeness walks,
stability under concurrent mutation, cursor soundness, boundary probes and total consistency.
Offset pagination **fails** under live inserts; keyset/cursor **passes**.

## Quickstart

```bash
bun install
bun run demo        # spawn fixture → full invariant battery → golden outcome
bun run dev         # server + UI on http://localhost:3102
```

CLI-only:

```bash
bun run cli -- run --config demo            # colored table (exit 1 if anything fails)
bun run cli -- run --config demo --json     # full machine-readable RunReport
bun run cli -- invariants                   # invariant catalog
```

## What it proves

| invariant         | offset (buggy)              | cursor (hardened) |
| ----------------- | --------------------------- | ----------------- |
| completeness      | ✓ PASS                      | ✓ PASS            |
| cursorSoundness   | ! WARN (PP-005 page drift)  | ✓ PASS            |
| boundaries        | ✗ FAIL (PP-007 + PP-008)    | ✓ PASS            |
| totals            | ✓ PASS                      | ✓ PASS            |
| stability         | ✗ FAIL (PP-003 duplicated)  | ✓ PASS            |

That table is the **expected demo outcome** — `pageproof demo` verifies it every run and exits 0.

## Invariants

- **completeness** — a mutation-free walk visits every row exactly once (PP-001 dupes, PP-002 skips)
- **cursorSoundness** — same cursor ⇒ same window; offset page-repeat documents drift (PP-005/PP-006)
- **boundaries** — negative page, zero/huge limits, garbage cursors must 4xx, never 5xx (PP-007/PP-008)
- **totals** — reported `total` equals walked rows (PP-009)
- **stability** — reader pages while a writer inserts ×12; no dupes, no lost rows (PP-003/PP-004)

## Docs

Full documentation, target-config guide and HTTP API reference: [`docs/DOCS.md`](docs/DOCS.md) —
also rendered in the UI's Docs tab.

## License

MIT © 2026 Anik Paul — see [LICENSE](LICENSE).
