# EnvLedger — the environment-variable contract auditor

![CI](https://github.com/envledger/envledger/actions/workflows/ci.yml/badge.svg)
![License](https://img.shields.io/badge/license-MIT-green.svg)
![Bun](https://img.shields.io/badge/runtime-bun%20%7C%20node%20%E2%89%A520-black)

> **Stop shipping "works on my machine". Ship an env contract.**

EnvLedger builds the full cross-file lineage of your environment variables —
**code usage ⇄ `.env.example` ⇄ `.env` ⇄ `docker-compose.yml` ⇄ `Dockerfile` ⇄ GitHub Actions** —
and turns it into an auditable contract with drift findings, Zod codegen, baselines, SARIF and a CI
fail gate. Every CLI command has a matching UI surface; both render the **same engine JSON**.

Existing tools only cover one slice: `dotenv-linter` lints `.env` syntax, `envalid`/`t3-env`
validate at runtime. EnvLedger is the first mainstream-grade tool to combine a repo-wide drift
matrix, secret hygiene, codegen and a CI gate in one deterministic engine.

## Features

- 🔎 **Usage scan** — every `process.env.X`, `process.env['X']`, `import.meta.env.X` (ts-morph AST)
- 🗂️ **Declaration scan** — `.env*`, `docker-compose.yml`, `Dockerfile` (ENV/ARG), `.github/workflows/*.yml`
- 🧮 **Drift matrix** — used-but-undeclared, declared-but-unused, conflicts, empty-but-used
- 🕵️ **Secret hygiene** — secret-shaped names with literal values in committed config surfaces
- 🧠 **8-rule engine** (`ENV001`–`ENV008`) — severity, file:line, fix recipe, docs link on every finding
- ⚡ **Zod codegen** — typed `env.schema.ts` with int/bool/url inference; boot-time fail-fast validation
- 🚦 **CI gate** — `audit --fail-on error` exits 1; baselines grandfather legacy debt
- 📤 **SARIF 2.1.0** — GitHub code scanning integration
- 🖥️ **UI dashboard** — Next.js viewer that renders engine report JSON (parity by construction)

## Quickstart

```bash
bun install

# 1. See the drift matrix on the bundled broken fixture
bun packages/cli/src/index.ts scan fixtures/demo-app

# 2. Gate it (exit code 1 — the fixture is deliberately broken)
bun packages/cli/src/index.ts audit fixtures/demo-app --fail-on error; echo "exit=$?"

# 3. Generate a typed env schema
bun packages/cli/src/index.ts codegen fixtures/demo-app -o env.schema.ts

# 4. Snapshot the contract, then diff any PR against it
bun packages/cli/src/index.ts snapshot fixtures/demo-app -o envledger.snapshot.json
bun packages/cli/src/index.ts diff fixtures/demo-app --against envledger.snapshot.json

# 5. Scan your own repo
bun packages/cli/src/index.ts scan path/to/your/repo
```

## CLI ⇄ UI parity

| CLI | UI surface |
|---|---|
| `envledger scan` | **Matrix** tab — drift matrix rendered from report JSON |
| `envledger audit --gate` | **Findings** tab — severity filters, fix recipes |
| `envledger codegen --zod` | **Schema** tab — generated Zod schema preview |
| — | **Docs** tab — purpose, run, how-it-works, features |

The UI is a *viewer*: it never re-implements engine logic. Feed it your own report via
`envledger scan <dir> --json` → paste/upload in the dashboard.

## Rule pack

| ID | Severity | Catches |
|---|---|---|
| `ENV001` | error | used but never declared anywhere |
| `ENV002` | warning | declared but never used (dead config / secret rot) |
| `ENV003` | error | used + declared, but missing from `.env.example` |
| `ENV004` | warning/info | secret-shaped variable with a literal value in a committed surface |
| `ENV005` | info | type-guessable (int/bool/url) → invite to codegen |
| `ENV006` | warning | conflicting literal values across files |
| `ENV007` | warning | declared empty in a live `.env` but used in code |
| `ENV008` | info | repo has env surface but no `.env.example` |

## Docs

- [docs/index.md](docs/index.md) — purpose, how to run, how it works, how it helps developers, features
- [docs/architecture.md](docs/architecture.md) — engine purity, pipeline, schema versioning, baselines
- [docs/cli.md](docs/cli.md) — full command reference with exit codes
- [fixtures/demo-app/README.md](fixtures/demo-app/README.md) — the planted-bug corpus + verified counts

## CI

`.github/workflows/ci.yml` typechecks every package and runs the fixture verification
(`bun run verify`). Use the gate in your own pipeline:

```yaml
- uses: oven-sh/setup-bun@v2
- run: bun install
- run: bun packages/cli/src/index.ts audit . --fail-on error
```

Or with the composite action in `packages/action/`.

## License

MIT
