# RaceBench CLI reference

Global: `racebench <command> [options]`.

## `init`

Writes a starter `racebench.scenarios.json`. Exit `0`.

## `list --config <file>`

Prints the scenario table (name, method, path, count, invariants). Exit `0` · `2` invalid config.

## `run --config <file>`

Fires the bursts and evaluates invariants.

| Option | Description |
|---|---|
| `--config <file>` | scenario file (default `racebench.scenarios.json`) |
| `--only <name>` | run a single scenario |
| `--json` | canonical engine JSON to stdout |
| `--sarif` | SARIF 2.1.0 |
| `--out <file>` | write output to file |
| `--fail-on <level>` | `error` (default) · `warning` · `info` |
| `--baseline <file>` | ignore recorded findings |
| `--update-baseline` | write current findings to the baseline first |

Exit codes: `0` all invariants hold · `1` findings ≥ threshold · `2` config/connection error
(ECONNREFUSED → "is the target API running?").

```bash
racebench run --config racebench.scenarios.json
racebench run --config racebench.scenarios.json --only coupon-redeem-atomic
racebench run --config racebench.scenarios.json --json --out report.json
racebench run --config racebench.scenarios.json --update-baseline --baseline racebench.baseline.json
```

## `audit [dir]`

Scans a repo for mutating endpoints lacking concurrency guards.

| Option | Description |
|---|---|
| `--json` / `--sarif` / `--out` | output formats |
| `--fail-on <level>` | `warning` (default) · `error` · `info` |

Exit codes: `0` · `1` · `2`.

```bash
racebench audit fixtures/demo-app
racebench audit src/ --json --out audit.json
```

## Config validation

`count` clamps to 1..500; `concurrency` to 1..200; unknown invariant types exit 2 with the valid
list. Invariant `getUrl`s resolve against `baseUrl` unless absolute.
