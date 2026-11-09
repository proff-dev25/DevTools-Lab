# PageProof — pagination correctness prover

![CI](https://github.com/pageproof/pageproof/actions/workflows/ci.yml/badge.svg)
![License](https://img.shields.io/badge/license-MIT-green.svg)
![Bun](https://img.shields.io/badge/runtime-bun%20%7C%20node%20%E2%89%A520-black)

> **Prove your cursor survives concurrent inserts. Most don't.**

Pagination is the most-shipped, least-tested code in existence. Offset pagination skips/duplicates
rows when data mutates between page fetches; cursors break when sort keys aren't unique; malformed
input 500s. Load testers measure throughput, not correctness. PageProof **proves** correctness with
five invariant suites — including paging through a **live concurrent mutation** — and reports the
exact rows skipped/duplicated.

## Features

- 🚶 **Completeness walk** — every page collected → no duplicates/skips, union vs declared `total`
- 🌪️ **Stability under mutation** — inserts a row mid-walk → catches the classic offset-shift bug
- 🎯 **Cursor soundness** — same cursor twice → identical window (deterministic pagination)
- 🧷 **Tie-break audit** — full walk with `limit=L` vs `limit=L+1` → ambiguous ordering detected
- 🧪 **Boundary probes** — page 0/−1/abc/∞, limit 0/1/100000, garbage cursors → must 4xx, never 5xx
- 🧠 **7 stable finding ids** (`PP001`–`PP007`) with evidence rows and fix recipes
- 🧩 **Offset + cursor strategies**, per-target dot-paths (`items`, `meta.total`, `nextCursor`)
- 📤 **SARIF 2.1.0**, JSON, human tables; **baselines**; exit-code **CI gate**; composite **GitHub Action**
- 🖥️ **Animated row-diff dashboard** (Next.js) that renders engine probe JSON

## Quickstart

```bash
bun install

# 1. Start the bundled buggy fixture API (5 endpoints, positive controls included)
bun fixtures/demo-api/src/server.ts --port 3101

# 2. Probe it — every planted bug gets caught
bun packages/cli/src/index.ts probe --config pageproof.config.json

# 3. Positive control: correct endpoints prove nothing is a false positive
bun packages/cli/src/index.ts probe --config pageproof.config.json --only "items (offset, correct)"
echo $?   # 0

# 4. Target your own API
bun packages/cli/src/index.ts init
# edit pageproof.config.json, then:
bun packages/cli/src/index.ts probe --config pageproof.config.json
```

## CLI ⇄ UI parity

| CLI | UI surface |
|---|---|
| `pageproof probe` | **Runs** tab — per-target invariant PASS/FAIL grid |
| report `walks[]` | **RowDiff** tab — animated page-by-page row diff (duplicates pulse) |
| report `probes[]` | **Boundary** tab — probe table with status/verdict chips |
| `pageproof probe --json` | **Findings** tab — id, target, evidence, fix |

The UI is a pure viewer: paste/upload your `probe --json` output — zero engine logic re-implemented.

## Invariant suites

| Suite | What it catches |
|---|---|
| Completeness | duplicate rows across pages, union ≠ declared total |
| Stability under mutation | offset pagination shifting when a row is inserted mid-walk |
| Cursor soundness | non-idempotent cursors (same cursor → different window) |
| Tie-break audit | sort keys without unique tie-breakers (rows shuffle between requests) |
| Boundary probes | 5xx on malformed input, ambiguous `limit=0` behavior |

## Docs

- [docs/index.md](docs/index.md) — purpose, how to run, how it works, how it helps developers, features
- [docs/architecture.md](docs/architecture.md) — engine purity, injectable HTTP, schema versioning
- [docs/cli.md](docs/cli.md) — full command reference with exit codes
- [fixtures/demo-api/README.md](fixtures/demo-api/README.md) — planted bugs → findings (verified)

## CI

```yaml
- uses: oven-sh/setup-bun@v2
- run: bun install
- run: |
    bun fixtures/demo-api/src/server.ts --port 3101 &
    bun packages/cli/src/index.ts probe --config pageproof.config.json --fail-on error
```

Or use the composite action in `packages/action/`.

## License

MIT
