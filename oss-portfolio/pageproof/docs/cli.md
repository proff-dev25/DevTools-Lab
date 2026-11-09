# PageProof CLI reference

Global: `pageproof <command> [options]`.

## `init`

Writes a starter `pageproof.config.json` in the current directory. Exit `0`.

## `probe` (alias: `run`)

Runs all invariant suites against every configured target.

| Option | Description |
|---|---|
| `--config <file>` | probe config (default `pageproof.config.json`) |
| `--url <baseUrl>` | ad-hoc target: base URL (requires `--path`) |
| `--path <apiPath>` | ad-hoc target: endpoint path |
| `--strategy <s>` | ad-hoc: `offset` (default) or `cursor` |
| `--limit <n>` | ad-hoc page size |
| `--items-path <p>` | dot path to items array |
| `--total-path <p>` | dot path to total (enables PP002) |
| `--only <name>` | probe a single target by configured name |
| `--json` | canonical engine JSON to stdout |
| `--sarif` | SARIF 2.1.0 |
| `--out <file>` | write output to file |
| `--fail-on <level>` | `error` (default) · `warning` · `info` |
| `--baseline <file>` | ignore findings recorded in the baseline |
| `--update-baseline` | write current findings to the baseline first |

Exit codes: `0` all invariants hold (post-baseline) · `1` findings at/above `--fail-on` · `2`
config or connection error.

```bash
pageproof probe --config pageproof.config.json
pageproof probe --url http://localhost:3101 --path /api/items --strategy offset
pageproof probe --config pageproof.config.json --only "items (offset, correct)"
pageproof probe --config pageproof.config.json --json --out report.json
pageproof probe --config pageproof.config.json --update-baseline --baseline pp.baseline.json
```

## Output shapes

- **JSON**: `{schemaVersion, tool, version, targets[], findings[], summary}`
- **SARIF 2.1.0**: rules = distinct finding ids; results include target + evidence in `message.text`
- **table**: per-target invariant PASS/FAIL, boundary probe table, findings with evidence + fix

## Config reference

See the annotated example in [docs/index.md](index.md#how-to-run). All dot paths use `a.b.c`
syntax resolved against each response body.
