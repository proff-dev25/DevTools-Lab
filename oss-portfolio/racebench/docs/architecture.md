# RaceBench — Architecture

## Parity contract

One canonical `Report` drives both surfaces: the CLI prints tables/JSON/SARIF; the UI renders the
same report (Scenarios/Timeline/Audit/Findings). UI types mirror the contract locally — no engine
logic in the UI.

## Engine purity & determinism

- Findings depend only on response statuses/bodies — never on timings. `offsetMs`/`durationMs` are
  observations for the UI timeline and are explicitly excluded from verdicts.
- The bundled fixture plants races with the **capture-before-await** pattern: every burst request
  reads the same stale value before any write lands, so failures are deterministic regardless of
  scheduling (verified across 3 consecutive runs).
- The engine takes an injectable `fetchImpl` (CLI wires global `fetch` + 15s timeout).

## Burst runner

Hand-rolled worker pool — no extra dependencies:

```
lanes = min(concurrency, count)
each lane: claim next index → record offsetMs → fetch → record durationMs/status/body(≤2KB)
```

All lanes run via `Promise.all`; results are indexed, so the report's `burst[]` preserves the
complete request timeline (dispatch offset + duration) for the UI scrubber.

## Invariants → rules mapping

| Invariant | Rule | Evidence |
|---|---|---|
| `exact-count` | RB001 | 2xx count vs observed field value + status histogram |
| `unique` | RB002 | duplicated values with counts |
| `floor` | RB003 | observed value vs floor |
| `monotonic` | RB004 | first non-increasing pairs |
| — | RB006 | non-2xx histogram (context) |
| — | RB007 | scenario without invariants |

`monotonic` field semantics: `"<arrayPath>.<itemField>"` (e.g. `events.seq` reads
`GET /api/events` → `doc.events[*].seq`).

## Audit scanner

ts-morph over `**/*.{ts,js}` (deps excluded): Express-style `app.post/put/patch/delete('route', handler)`
and Nest-style `@Post('route')` decorators. Handler source (inline fn or same-file named function)
is searched for guard signals: `idempotency-key`, `if-match`/`etag`/`if-none-match`, `ON CONFLICT`/
upsert/`INSERT OR REPLACE`/`INSERT IGNORE`, `$transaction`/`withTransaction`, `FOR UPDATE`,
advisory/`redlock`, optimistic `version`. Routes with no signal → RB005.

## Finding schema (schemaVersion 1)

```ts
interface Finding {
  id: string;            // RB001…
  severity: 'error' | 'warning' | 'info';
  scenario?: string;     // scenario findings carry the scenario name
  title: string;
  detail: string;
  evidence: string[];
  fix: string;
  docsPath: string;
}
```

## Baselines & gate

`--update-baseline` writes `{schemaVersion, tool, findings: [{id, scenario?}]}`; `--baseline`
filters matches (id or id|scenario) in the CLI layer. Exit verdicts apply post-filter.

## Runtime model

CLI runs via Bun or the tsx-based bin; engine packages export TS source with an explicit exports
map; a bundling step (tsup) is the planned publish path.
