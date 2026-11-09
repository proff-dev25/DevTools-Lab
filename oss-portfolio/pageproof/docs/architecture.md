# PageProof — Architecture

## Parity contract

The engine produces one canonical `Report`; the CLI prints it (table/JSON/SARIF) and the UI renders
it (Runs / RowDiff / Boundary / Findings). The UI defines local TS types mirroring the report
contract — no engine logic lives in the UI.

## Engine purity

- `packages/engine` has **zero** runtime dependencies. HTTP is injected (`FetchImpl`) — the CLI
  binds global `fetch` with `AbortSignal.timeout(10s)`.
- No `Date.now()` / `Math.random()` in engine output. Durations are per-request observations, not
  findings inputs.
- Findings sort deterministically (`id`), target order follows config order.

## Determinism design (the subtle part)

Probing a **live API** must stay deterministic for CI. The bundled fixture engineers its bugs to be
deterministic:

- **Offset ties** (`/api/products`): the tie shuffle is seeded by `page` only — every walk hits the
  same "unstable" ordering, so PP001/PP002/PP005 fire identically on fresh and warm servers.
- **Cursor repeats** (`/api/orders`): a repeat-streak state machine shifts the window ONLY on
  consecutive same-`(cursor,limit)` requests — exactly what the cursor-soundness suite does, and
  exactly what forward walks never do. PP004 fires deterministically; walks stay clean.
- **Mutation stability**: the suite pre-cleans any leftover probe row (idempotent after crashes),
  inserts mid-walk, and deletes after — PP003 is deterministic.

Verified: 5 consecutive `probe --json` runs (fresh + warm server) → byte-identical findings.

## Suites → rules mapping

| Suite | Rules | Evidence |
|---|---|---|
| Completeness | PP001 (dupes), PP002 (union vs total) | item ids + page/index |
| Stability | PP003 | missing ids, re-appearing ids |
| Cursor soundness | PP004 | first item of each replay |
| Tie-break | PP005 | sequence divergence |
| Boundary | PP006 (5xx), PP007 (limit=0 ambiguity) | probe name + status |

## Finding schema (schemaVersion 1)

```ts
interface Finding {
  id: string;          // PP001…
  severity: 'error' | 'warning' | 'info';
  target: string;      // configured target name
  title: string;
  detail: string;
  evidence: string[];
  fix: string;
  docsPath: string;
}
```

## Baselines

`--update-baseline` writes `{schemaVersion, tool, findings: [{id, target}]}`; `--baseline` filters
(matching by `id` or `id|target`) in the CLI layer. Gate verdicts apply post-filter.

## Runtime model

CLI runs via Bun or the `tsx`-based bin launcher. Engine packages export TS source with an explicit
`exports` map; a bundling step (tsup) is the planned publish path.
