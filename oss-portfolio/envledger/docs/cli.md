# EnvLedger CLI reference

Global: `envledger <command> [dir] [options]` — default dir is the current directory.
Every command supports `--json` (canonical engine JSON on stdout).

## `scan [dir]`

Print the drift matrix and findings.

| Option | Description |
|---|---|
| `--json` | canonical Report JSON to stdout |
| `--sarif` | SARIF 2.1.0 output |
| `--out <file>` | write output to file instead of stdout |

Exit codes: `0` always (informational).

```bash
envledger scan fixtures/demo-app
envledger scan . --json --out report.json
```

## `audit [dir]`

Scan + gate. The CI workhorse.

| Option | Description |
|---|---|
| `--fail-on <level>` | `error` (default) · `warning` · `info` |
| `--json` / `--sarif` / `--out` | output formats (post-baseline filtering) |
| `--baseline <file>` | ignore findings recorded in the baseline |
| `--update-baseline` | write current findings to the baseline first |

Exit codes: `0` clean (or below threshold) · `1` findings at/above threshold · `2` usage error.

```bash
envledger audit . --fail-on error
envledger audit . --fail-on warning --baseline envledger.baseline.json
envledger audit . --update-baseline --baseline envledger.baseline.json   # one-time re-baseline
```

## `codegen [dir]`

Generate a typed Zod env schema from the ledger.

| Option | Description |
|---|---|
| `-o, --out <file>` | output path (default `env.schema.ts`) |
| `--format <f>` | `zod` (only format today) |

Exit codes: `0` written · `2` bad format/dir.

```bash
envledger codegen . -o src/env.schema.ts
```

## `snapshot [dir]`

Write the current env contract as a snapshot file.

| Option | Description |
|---|---|
| `-o, --out <file>` | snapshot path (default `envledger.snapshot.json`) |

Exit codes: `0`.

## `diff [dir]`

Compare the current contract against a snapshot.

| Option | Description |
|---|---|
| `--against <file>` | snapshot produced by `envledger snapshot` |

Prints `ADDED / REMOVED / CHANGED` variable lists.

Exit codes: `0` no drift · `1` drift · `2` error.

```bash
envledger snapshot . -o envledger.snapshot.json
envledger diff . --against envledger.snapshot.json
```

## Program info

`envledger --version` → engine version · `envledger --help` → command list.
