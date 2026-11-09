# QueueLens — Architecture

## Parity contract

One canonical `Report` (JSON) drives both surfaces: the CLI prints tables/JSON/SARIF/DOT; the UI
renders the same report (Topology/Findings/Live). The UI defines local TS types mirroring the
contract and contains zero engine logic.

## Engine purity

- No wall clocks: the cron overlap window is pinned to `Date.UTC(2025, 0, 6)` (a Monday) + 7 days.
- No randomness: Levenshtein, graph reasoning and set intersections are pure.
- Deterministic ordering: nodes sorted as discovered per file traversal, findings sorted by
  severity-then-id; verified byte-identical across runs (`cmp`).
- `probe` is the only IO beyond reading the scanned repo; it returns counters only (no timestamps).

## Pipeline

```
 scanBullMq(file)                    scanRabbitMq(file)
 ts-morph NewExpression/CallExpr     PropertyAccess call matching
 new Queue(name, opts)               assertQueue / assertExchange
 new Worker(name, h, opts)           bindQueue / publish / consume
 x.add(name, data, opts)             prefetch → prefetchScopes
 x.addBulk([...])  x.on(ev)
 name resolve: literal | same-file const alias
        ▼
 TopologyGraph { nodes, workers, producers, bindings, prefetchScopes }
        ▼
 applyRules(graph)
 QL001 orphan consumer          QL002 black hole (queue | exchange | typo-checked)
 QL003/004 worker handlers      QL005 retries w/o backoff      QL006 removeOnFail
 QL007 repeat jobId             QL008 cron overlap (fixed window)
 QL009 typo (Levenshtein ≤ 2)   QL010 rabbit prefetch
        ▼
 Report → json.ts (JSON+SARIF) · table.ts (ANSI) · graphfmt/dot.ts
```

## Name resolution

Queue names are typically `new Queue('email-queue')` or
`const QUEUE = 'email-queue'; new Queue(QUEUE)`. The resolver accepts string literals and same-file
const aliases (1 level). Unresolved names become `<unresolved>` nodes flagged `unresolved` and are
excluded from orphan/black-hole verdicts (to avoid false positives on dynamic naming).

## Finding schema (schemaVersion 1)

```ts
interface Finding {
  id: string;        // QL001…
  severity: 'error' | 'warning' | 'info';
  title: string;
  detail: string;
  file?: string;
  line?: number;
  fix: string;
  docsPath: string;
}
```

## Baselines & gate

`audit --update-baseline` writes `{schemaVersion, tool, findings: [{id, file?}]}`; subsequent
`audit --baseline` filters matches (id or id|file) in the CLI layer; exit verdicts apply to
remaining findings.

## Runtime model

CLI runs via Bun or the tsx-based bin; engine packages export TS source with an explicit exports
map. A bundling step (tsup) is the planned publish path.
