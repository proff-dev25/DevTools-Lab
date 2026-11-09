# EnvLedger — Architecture

## The parity contract

Every CLI command maps 1:1 to a UI surface, and both render **identical engine JSON**:

| Engine output | CLI consumer | UI consumer |
|---|---|---|
| `Report` (JSON) | `scan --json` / stdout | `fetch('/report.sample.json')` or pasted/uploaded JSON |

The UI (`packages/ui`) contains **zero engine logic**. It is a viewer with local TypeScript types
that mirror the report contract. If the engine changes shape, `schemaVersion` bumps and the UI
types are updated — never re-derived logic.

## Engine purity

`packages/engine` is pure and deterministic:

- No `Date.now()`, `Math.random()`, `process.cwd()` dependence or ambient state.
- All traversal is sorted (`file, line, name`) before output.
- Verified in CI: two consecutive `scan --json` runs on the fixture are byte-identical (`cmp`).
- The only IO is *reading* the scanned directory.

## Pipeline

```
   scanUsages(dir)          scanDeclarations(dir)
   ts-morph AST walk        .env* parse          compose parse
   process.env.NAME         KEY=VALUE            services.*.environment
   process.env['NAME']      export KEY=...       env_file (listed, not merged)
   import.meta.env.NAME     quotes stripped      Dockerfile ENV/ARG
        │                          workflows env maps
        ▼                                ▼
   EnvUsage[]                    EnvDeclaration[]
        └───────────► buildMatrix() ◄──────────┘
                          │
              MatrixRow[] (one row per var)
                          │
                     applyRules()
              ENV001…ENV008 (pure fns)
                          │
                    Finding[]
                          │
   ┌──────────────────────┼───────────────────────┐
   ▼                      ▼                       ▼
reporter/json       reporter/sarif         reporter/table
canonical Report    SARIF 2.1.0            ANSI matrix+findings
   │                                             
   └── Report.schemaPreview = generateZodSchema(matrix)   (codegen/zod)
```

## Finding schema (schemaVersion 1)

```ts
interface Finding {
  id: string;        // stable rule id (ENV001…)
  severity: 'error' | 'warning' | 'info';
  title: string;
  detail: string;    // human explanation with evidence
  file?: string;     // repo-relative
  line?: number;     // 1-based
  fix: string;       // actionable recipe
  docsPath: string;  // docs anchor
}
```

Rules may only *add* ids; ids are never repurposed. UI/baselines rely on that.

## Baselines

`audit --update-baseline` writes `{schemaVersion, tool, findings:[{id, file?}]}`. Subsequent
`audit --baseline` runs filter matching findings (matched by `id` or `id|file`) **in the CLI layer**
— the engine stays pure. Gate verdicts apply to the *remaining* findings.

## Type inference (codegen)

`guessType` classifies from declared values only (never code semantics): `/^\d+$/` → int,
`true|false` → bool, `scheme://` → url, else string. Generated schemas: int →
`z.coerce.number().int()`, bool → `z.enum(['true','false']).transform(...)`, url →
`z.string().url()`, required strings → `z.string().min(1)`, declared-but-unused → `.optional()`.

## Runtime model

Packages are TypeScript-first: the CLI runs via `tsx` (the `bin/envledger.mjs` launcher registers
`tsx/esm`) and via Bun directly. A bundling step (tsup) is the planned publish path; the engine
exports plain TS source with an explicit `exports` map today so tooling resolves types precisely.
