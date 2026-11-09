# QueueLens CLI reference

Global: `queuelens <command> [args] [options]`.

## `scan [dir]`

Print the topology summary and findings.

| Option | Description |
|---|---|
| `--json` | canonical Report JSON (graph + findings) |
| `--sarif` | SARIF 2.1.0 |
| `--out <file>` | write output to file |

Exit codes: `0` always (informational).

## `graph [dir]`

Export the topology graph.

| Option | Description |
|---|---|
| `--format <f>` | `json` (default) or `dot` (Graphviz) |
| `--out <file>` | write output to file |

Exit codes: `0` · `2` bad format.

```bash
queuelens graph . --format dot | dot -Tsvg -o topology.svg
```

## `audit [dir]`

Scan + gate.

| Option | Description |
|---|---|
| `--fail-on <level>` | `error` (default) · `warning` · `info` |
| `--json` / `--sarif` / `--out` | output formats (post-baseline) |
| `--baseline <file>` | ignore recorded findings |
| `--update-baseline` | write current findings to the baseline first |

Exit codes: `0` clean · `1` findings ≥ threshold · `2` usage error.

## `probe`

Join static topology with live BullMQ stats.

| Option | Description |
|---|---|
| `--redis <url>` | required; Redis connection URL |
| `--dir <dir>` | directory to scan (default `.`) |
| `--json` | full joined JSON (topology + live + findings) |
| `--out <file>` | write JSON to file |

Exit codes: `0` · `2` Redis unreachable (clean error message).

```bash
queuelens probe --redis redis://localhost:6379 --dir services/api
```

## Program info

`queuelens --version` → engine version · `queuelens --help` → command list.
