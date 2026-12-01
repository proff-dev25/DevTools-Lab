# QueueLens documentation

**QueueLens** is a **static** queue topology auditor for TypeScript/JavaScript codebases that use **BullMQ** (Redis) or **RabbitMQ** (amqplib). Your queues are load-bearing infrastructure — QueueLens audits them the way you audit your database schema: by reading the code, not by waiting for production to page you.

It scans a repository with regex heuristics, reconstructs the publish ⇄ consume topology graph, and flags **topology rot**: black-hole publishers, orphan consumers, missing failure handlers, unbounded retries, missing DLQ strategy, non-idempotent processors, overlapping cron schedules, and duplicate BullMQ queue declarations.

An **optional Redis probe** reads BullMQ queue depth counters (waiting/active/completed/failed) when Redis is reachable. QueueLens is **not** a runtime APM tool: it does not detect poison messages, inspect live job payloads, or trace per-job failures in production — only static topology rules plus those optional depth counts.

## How scanning works

- **Walk**: `.ts .tsx .js .jsx .mjs .cjs` files only; skips `node_modules .git dist build .next coverage`; skips files > 1 MB; deterministic (sorted) order.
- **BullMQ extraction**: `new Queue('name')` declarations, a scan-wide `const x = new Queue(...)` → variable map (so publishes resolve across files), `x.add('job', payload, opts)` with textual `retries` / `backoff` / `repeat` options, `new Worker('name', processor)` plus `.on('failed' | 'error')` handlers within 2000 chars of creation, and brace-counted processor bodies scanned for mutation keywords and `job.id` usage.
- **amqp extraction**: `assertExchange`, `assertQueue`, `publish(exchange, routingKey, …)`, `sendToQueue`, `consume`, `bindQueue`.
- **Graph**: deterministic, sorted nodes/edges. Mermaid export via `flowchart LR` (queues `[(name)]`, workers `{{name}}`, publishers `[file]`, exchanges subroutine boxes, edge labels = job names).

## Detection rules reference

| Code | Severity | Subject | Trigger |
| --- | --- | --- | --- |
| Q001 | high | queue / exchange | Publishes exist but no consumer/binding anywhere in the repo (black hole). |
| Q002 | medium | queue | A consumer listens, but nothing publishes to that queue (orphan). |
| Q003 | high | worker | BullMQ worker without `.on('failed')`/`.on('error')` within 2000 chars. |
| Q004 | medium | job | `retries: Infinity` or `retries >= 1000` on a publish. |
| Q005 | medium | repo | No queue/exchange named `*failed*`/`*dlq*`/`*dead*` exists (max one finding per repo). |
| Q006 | info | worker | Processor mutates state (create/update/insert/delete/save/send/charge) and never references `job.id`. |
| Q007 | low | queue | Two repeatable jobs on the same queue share an identical cron pattern. |
| Q008 | low | queue | Same BullMQ queue name declared via `new Queue(...)` in more than one file. |

Finding ids are stable (`Q001:analytics`, `Q004:images:resize`, `Q005:repo`, `Q008:emails`, …) and are what the audit baseline pins. The bundled demo fixture yields **11** findings (Q001–Q007 only); run `npm run demo` to verify that golden set in CI.

### Documented rule adjustments

Two deliberate refinements keep the signal-to-noise honest:

1. **Q001 exempts repeatable-only queues.** A queue whose *only* publications are cron/repeat jobs is a scheduler-feed pattern (the demo `maintenance` queue); QueueLens reports its pathology via Q007 (overlapping repeatables) instead of crying black hole.
2. **Q003/Q006 target failure-unaware, live workers.** Orphan workers (Q002) are dead code — failure handling there is moot, so Q003 skips them. Workers that already wire `.on('failed')` handlers have demonstrated failure-mode design, so Q006 (idempotency hint) focuses on the unguarded ones.

## CLI

All commands accept `[dir]` (default `.`). Exit codes: `0` success, `1` findings/audit violations/unknown queue, `2` bad directory or usage.

| Command | Purpose |
| --- | --- |
| `queuelens scan [dir] [--json] [--out <file>]` | Colored topology + findings summary; `--json` prints the full report. |
| `queuelens audit [dir] [--max-severity <level>] [--baseline <file>]` | CI gate — exit 1 if any finding ≥ max severity (default `high`). Baseline `{ids:[...]}` excludes known findings. |
| `queuelens graph [dir] [--mermaid] [--json]` | Mermaid topology (default) or graph JSON with `--json`. |
| `queuelens explain <queueName> [dir]` | Publishers (file:line, job names, options), consumers, repeatables, related findings. Unknown name → message + exit 1. |
| `queuelens probe [--redis <url>]` | Live BullMQ depth counts per known queue. Unreachable Redis → warning, exit 0. |
| `queuelens baseline [dir] [--out <file>]` | Write current finding ids as `{ids:[...]}` (default `.queuelens-baseline.json`). |

Severity order: `critical > high > medium > low > info`.

## HTTP API (web UI parity, default port 3103)

| Endpoint | Purpose |
| --- | --- |
| `GET /api/health` | `{ok, name, version, uptimeSec}` |
| `GET /api/report` | Full report (meta, nodes, edges, repeatables, findings, mermaid, stats). |
| `POST /api/scan` | Scan — `{"path": "/any/project"}` audits any folder (omitting `path` rescans the demo fixture); returns a fresh report. |
| `POST /api/scan/reset` | Restore the bundled demo fixture as the scan target. |
| `GET /api/history` | Last 8 scans, newest first (`{entries: [{id, at, target, summary, report}]}`). |
| `GET /api/export?format=json\|md` | Download the current report as an attachment. |
| `GET /api/graph` | `{nodes, edges, mermaid}` |
| `GET /api/explain/:queue` | Deep-dive on one queue/exchange (404 JSON if unknown). |
| `POST /api/probe` | `{redisUrl?}` → `{status: ok\|unreachable\|skipped, queues?, message?}` — never throws. |
| `GET /api/docs` | `{markdown, html}` rendered from `docs/DOCS.md`. |

`GET /` serves the vanilla SPA (Topology / Findings / Explain / Probe / Docs tabs) with the port injected — no CDNs, no build step. The Explain tab calls `GET /api/explain/:queue` (CLI parity with `queuelens explain`).

## Probe

The optional live probe connects to Redis (env `REDIS_URL` or `redis://127.0.0.1:6379`, 2s timeout) and reads waiting / active / completed / failed counters per discovered queue via BullMQ. Unreachable Redis is **normal** — you get a clear warning and static analysis continues. It never throws.

## Limitations (honest)

- **Static only** — no poison-job detection, no live payload inspection, no distributed tracing. The probe returns aggregate BullMQ counts per queue name, not per-job diagnosis.
- Regex heuristics, not a type checker: dynamic queue names (`new Queue(variable)`), aliased imports, re-exported queue factories and string-built names are not understood.
- Failure-handler and processor-body windows are character-bounded (2000 / 4000 chars) — extremely large inline processors may be truncated.
- Cross-file publish resolution relies on `const x = new Queue('name')` variable bindings; factories (`makeQueue('name')`) are invisible.
- amqp consumers are tracked per queue name without `bindQueue` inference beyond explicit bindings.

## License

MIT — © 2026 Anik Paul. Built by Anik Paul.

## Scan any project from the UI

The Topology tab has a **Scan a project** card. Type any project folder path on this machine
(absolute, or relative to the QueueLens root) and press **Scan project** — the static extractor will
parse that project's BullMQ / RabbitMQ topology and re-render the graph, findings and mermaid export.
**Demo fixture** restores the bundled example. The Probe tab then joins the freshly scanned queue
names with live Redis counters (existing Redis URL input).

- API: `POST /api/scan` with `{"path": "/path/to/project"}` (400 with an actionable message when invalid); `POST /api/scan/reset` returns to the demo fixture.
- CLI parity: `queuelens scan /path/to/project` produces the same topology + findings.

## UI extras

### Scan history

Every scan — boot, demo restore or "scan any project" — is recorded in an in-memory ring
buffer (last 8). The Topology view's **Recent scans** card lists them (target, time, node +
finding summary); clicking an entry reopens that full report (graph, findings, mermaid).

- API: `GET /api/history` → `{ entries: [{ id, at, target, summary, report }] }` (newest first).

### Report export

Download the current report from the Scan card:

- `⬇ JSON` → `queuelens-report.json` (full machine-readable report).
- `⬇ MD` → `queuelens-report.md` (GitHub-ready Markdown: topology stats, findings table, mermaid diagram).
- API: `GET /api/export?format=json` or `GET /api/export?format=md`
  (served with `Content-Disposition: attachment`).
- CLI parity: `queuelens scan <dir> --out report.json` already writes the same JSON.
