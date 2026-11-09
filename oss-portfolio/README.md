# OSS Portfolio — Phase 2

Four **completely independent** open-source developer tools, built to the same proven blueprint with
full **CLI ⇄ UI parity**. No shared code, no cross-project dependencies — each folder below is a
self-contained project you can publish as its own repository.

| Project | What it proves / audits | MVP commands | Verified |
|---|---|---|---|
| **EnvLedger** | The env-var contract: code usage ⇄ .env ⇄ compose ⇄ Dockerfile ⇄ CI | `scan` · `audit --gate` · `codegen --zod` · `snapshot` · `diff --against` | 18 findings on fixture · byte-identical determinism · SARIF · baselines · zod codegen compiles |
| **PageProof** | Pagination correctness: completeness, mutation stability, cursor soundness, tie-breaks, boundaries | `init` · `probe` (alias `run`) | 13 findings (PP001–007) · 5 deterministic runs · positive controls pass · SARIF · baselines |
| **QueueLens** | Queue topology health: black holes, orphans, missing handlers, retry hygiene, cron pileups, typos | `scan` · `graph` · `audit --gate` · `probe --redis` | 13 findings (QL001–010) · byte-identical determinism · DOT export · graceful probe fallback |
| **RaceBench** | Concurrency invariants: lost updates, double-submits, overdrafts, raced counters + idempotency audit | `init` · `list` · `run --config` · `audit` | 4 planted races caught + 4 audit findings · verdict map exact · 3-run determinism · SARIF · baselines |

Every project ships:

```
<project>/
├── packages/
│   ├── engine/          # pure TS core — deterministic, byte-identical output
│   ├── cli/             # Commander thin layer (JSON / SARIF / table output, exit-code gates, baselines)
│   ├── ui/              # Next.js single-page dashboard — renders engine JSON only (parity by construction)
│   └── action/          # composite GitHub Action wrapping the fail gate
├── fixtures/            # deliberately-broken sample apps = the verification corpus
├── docs/                # index.md (purpose · how to run · how it works · how it helps devs · features)
│                        # architecture.md · cli.md
├── scripts/verify.sh    # CI verification: runs the real CLI against the real fixtures
├── .github/workflows/   # CI: typecheck everything + fixture verification
├── README.md · LICENSE (MIT) · tsconfig.base.json
└── project docs in every fixture README (planted bug → finding map, verified counts)
```

## Run any project

```bash
cd <project>
bun install          # or npm install
bun run typecheck    # engine + cli + ui + fixtures, all strict
bun run verify       # real fixture verification (the "test suite", without test files)
bun packages/cli/src/index.ts scan fixtures/<fixture>   # see it work
```

Fixture servers (PageProof :3101, RaceBench :3102) start with their own `bun src/server.ts --port …`.

## Status

- ✅ EnvLedger, PageProof, QueueLens, RaceBench — built and verified end-to-end in this workspace
  (typechecks clean, fixture verifications green, all outputs inspected).
- 📋 Remaining ideas (FlakeGuard, CronAtlas, FlagScope, BackfillKit, ErrorAtlas, SocketProof,
  TimeCop, MigrationRehearsal) are fully specced in [`../project-ideas.md`](../project-ideas.md) and
  follow the same blueprint.
