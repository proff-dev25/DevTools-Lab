# PageProof — Documentation

## Purpose

Every API team ships pagination; almost nobody tests it. The failure modes are silent: readers see
duplicate rows (double-charged carts, repeated posts), rows silently vanish, cursors return
different data on retry, sort ties shuffle between requests, and malformed input crashes endpoints
with 5xx. PageProof is a **correctness prover**: it walks your paginated endpoints like a real
client — including paging through a **live concurrent mutation** — and reports exactly which
invariant broke and which rows were affected.

**This project helps developers/engineers during development by:**

1. **Pre-merge regression gates** — pagination bugs fail CI instead of support tickets.
2. **Evidence, not vibes** — the report names the duplicated/skipped rows (page numbers included).
3. **Migration safety** — switching offset → cursor? Run PageProof against both and compare.
4. **Boundary hardening** — malformed pagination input must 4xx; PageProof fails endpoints that 500.
5. **Client contract confidence** — cursor soundness means retries/resumes are safe.

## How to run

Prerequisites: Node ≥ 20 or Bun ≥ 1.3; the target API must be reachable over HTTP.

```bash
git clone https://github.com/pageproof/pageproof && cd pageproof
bun install

# Demo: bundled fixture with planted pagination bugs (port 3101)
bun fixtures/demo-api/src/server.ts --port 3101 &
bun packages/cli/src/index.ts probe --config pageproof.config.json
```

Target your own API — `pageproof init` writes a starter config:

```jsonc
{
  "targets": [
    {
      "name": "my-api (cursor)",
      "baseUrl": "https://api.example.com",
      "path": "/v2/items",
      "strategy": "cursor",           // "offset" (page/limit) or "cursor" (nextCursor)
      "limit": 20,
      "maxPages": 25,
      "itemsPath": "data.items",      // dot path to the items array
      "totalPath": "data.total",      // optional — enables PP002
      "nextCursorPath": "data.nextCursor",
      "idPath": "id",
      "mutation": {                   // optional — enables the stability suite
        "mutateUrl": "https://api.example.com/__test__/insert",
        "mutateMethod": "POST",
        "deleteUrl": "https://api.example.com/__test__/insert/pp-mutation-probe",
        "deleteMethod": "DELETE"
      }
    }
  ]
}
```

The mutation hook is any endpoint that inserts a row that sorts FIRST — the bundled fixture ships
`POST /api/__test__/mutate` + `DELETE /api/__test__/mutate/aa-mutation-probe`.

UI dashboard: `cd packages/ui && bun run dev` → http://localhost:3202. Load the bundled
`report.sample.json` or paste your own `probe --json` output.

## How it works

```
        ┌─────────────────────────── runProbe(targets) ────────────────────────────┐
        │                                                                          │
   ① Completeness walk        ② Stability under mutation       ③ Cursor soundness
   page=1..N / cursor chain    baseline walk → insert row      same cursor × 2 → compare
   collect items + dupes       mid-walk → walk again           canonical JSON of windows
   union vs total                                                       │
        │                       ④ Tie-break audit              ⑤ Boundary probes
        │                       limit L vs L+1 full walks       page 0/-1/abc/∞, limit
        │                       sequence equality              0/1/100000, garbage cursor
        └──────────────────────────────┬───────────────────────────────────────────┘
                                       ▼
                    findings PP001–PP007 → Report (JSON | SARIF | table)
```

- **Engine purity**: findings depend only on server responses — no clocks, no randomness. The
  bundled fixture is deterministic by construction (per-page tie seeds, repeat-cursor state
  machine), so CI produces identical findings on every run (verified 5× on fresh and warm servers).
- **Injectable HTTP**: the engine takes a `fetchImpl`; the CLI wires global `fetch` with timeouts.
- **Positive controls**: `/api/items` (offset) and `/api/items/keyset` (cursor) are correct and must
  pass every suite — proof against false positives.

## Features

- 5 invariant suites, 7 stable finding ids with evidence + fix recipes
- Offset & cursor strategies; per-target config with dot paths
- Live-mutation stability testing via pluggable mutation hooks
- Deterministic probe runs (findings, not timings)
- SARIF 2.1.0 (GitHub code scanning), canonical JSON, human tables
- Baselines (`--baseline`, `--update-baseline`) and `--fail-on` gate semantics
- Composite GitHub Action
- Animated row-diff dashboard (Runs / RowDiff / Boundary / Findings / Docs tabs)

## CLI reference (summary)

| Command | Purpose | Exit codes |
|---|---|---|
| `init` | write starter `pageproof.config.json` | 0 |
| `probe` (alias `run`) | run all invariant suites | 0 pass · 1 findings · 2 config/connection |
| `--only <name>` | probe a single target | — |
| `--json` / `--sarif` / `--out` | output formats | — |
| `--fail-on <level>` | gate threshold (default `error`) | — |
| `--baseline <file>` / `--update-baseline` | grandfather known debt | — |

Full reference: [docs/cli.md](cli.md).

## How it helps during development (scenarios)

- **Offset + concurrent writes**: writer inserts while reader pages → PP003 names the duplicated
  rows. Fix: keyset pagination. Re-run → pass.
- **Sort without tie-break**: `ORDER BY created_at` on a column with duplicates → PP005. Fix:
  `ORDER BY created_at, id`.
- **Cursor from a cache**: replayed cursor returns a different window → PP004.
- **`limit=0` weirdness**: ambiguous 200+empty → PP007. Decide and document.
- **`page=abc` → 500**: PP006. Fix: input validation → 400.

## FAQ

**Does it modify my data?**
Only through the mutation hook you configure — it inserts one probe row and deletes it afterwards
(best-effort pre-clean makes runs idempotent).

**What about GraphQL/keyset variants?**
Cursor mode covers `nextCursor`-style keysets. GraphQL Relay connections map to
`itemsPath: edges[*].node` (v1 roadmap).

**Determinism?** Findings are deterministic when the target behaves deterministically. The bundled
fixture is engineered to be deterministic (fixed per-page tie seeds, repeat-cursor streak state),
verified over 5 consecutive probe runs.
