# SocketProof — record, replay & chaos-test WebSocket contracts

> **"Your WebSocket layer has zero tests. Fix that."**
> Realtime layers ship with almost no testing culture: nobody validates message schemas,
> nobody tests reconnect storms, duplicate delivery, or out-of-order events — then
> production breaks during the flash sale. SocketProof records real WebSocket sessions
> into replayable traces, infers per-event payload contracts, asserts a live server
> against them, chaos-replays disconnects/dupes/reorder/slow/flood, and runs scripted
> scenario specs — catching planted server bugs deterministically.

---

## Purpose (why it hurts)

- Realtime layers (Socket.IO, `ws`) are the least-tested code in most stacks.
- Payload schemas drift silently: one service renames a field and every client breaks.
- Reconnect logic is never exercised: backlog gaps, duplicate application of retried
  messages, missed acks — all invisible until a mobile network flaps.
- `mock-socket` mocks *clients*; load testers measure throughput, not *contracts*.
  Nothing mainstream records a real session and turns it into an assertable,
  chaos-injectable contract. SocketProof fills that gap.

## How to run

```bash
# workspace UI + HTTP API (default port 3111)
bun install
bun run dev            # http://localhost:3111

# CLI (same engine)
bun run cli -- record --demo --out traces/demo.json
bun run cli -- infer --trace traces/demo.json
bun run cli -- check --trace traces/demo.json --url demo
bun run cli -- chaos --trace traces/demo.json --url demo --profile all --seed 42
bun run cli -- scenarios --url demo
bun run cli -- diff a.json b.json
bun run cli -- golden promote traces/demo.json
bun run cli -- golden check --demo --seconds 3
bun run cli -- replay traces/demo.json --out replay.js
bun run cli -- demo    # full golden pipeline against the bundled fixture

# typecheck
bun run typecheck
```

The bundled fixture (a `ws` chat server with planted bugs) is spawned in-process for
`demo`/`--url demo` targets; pass any reachable `ws://host:port` to audit a real server.

## How it works

```
engine (pure, deterministic)          surfaces (thin wrappers)
┌────────────────────────────┐        ┌──────────────────────────┐
│ recorder  → trace JSON     │        │ cli/index.ts  (Commander)│
│ schema    → contract JSON  │──run──▶│ server/index.ts (Express)│
│ check     → findings       │        │ ui/           (vanilla)  │
│ chaos     → findings+probe │        └──────────────────────────┘
│ scenarios → step results   │        every fetch carries
│ diff      → drift report   │        XTransformPort (gateway parity)
└────────────────────────────┘
```

- **Wire assumption:** text frames parseable as JSON. `{event, data, ackId?}` envelopes
  are *event frames*; anything else is bucketed as `raw`.
- **Trace** = `{meta:{url, recordedAt, durationMs, frameCount, mode}, events:[{seq, tMs, dir, kind, event?, data?, ackId?, raw?}]}`, stored under `data/traces/`.
- **Contract** = per-event **shallow inferred** `SchemaNode` (leaf types, object keys, array
  items, nullability merged across recorded samples — not a full JSON Schema compiler) + ack
  stats. It IS the editable spec. Non-JSON text frames are bucketed as `raw`, not parsed.
- **Determinism:** chaos profiles use a seeded PRNG (`--seed`, default 42); the demo
  conversation is scripted — `bun run demo` output is byte-stable.
- **Fixture lifecycle:** demo targets spawn the bundled chat server in-process on an
  ephemeral port; the server serializes engine ops through one queue and closes the
  fixture after each op (mirrors the CLI).
- **PATH RULE:** every filesystem path anchors to `import.meta.url` — never `process.cwd()`.

### Planted bugs in the bundled fixture (`fixtures/chat-server/`)

| Bug | Where | What proves it |
|---|---|---|
| Reconnect backlog skips one message from the disconnect window | `server.ts` backlog slice | `reconnect-backlog.json` scenario fails with SF001 (`…missing from the reconnect window`) |
| Duplicate delivery double-applies (no idempotency by ackId) | `message` broadcast | chaos `dupes` profile raises SC004 (same send → multiple distinct seq echoes) |

## CLI reference

All commands accept `--url ws://host:port` or `--url demo` / `--demo` (bundled fixture).
Exit codes: **0** clean · **1** gate failed (findings, failed scenarios, or demo golden mismatch) · **2** usage error.

| Command | Flags | What it does |
|---|---|---|
| `record` | `--url <ws\|demo>` · `--demo` · `--seconds 1-120` (default 10) · `--out <file>` · `--json` | capture a session into a replayable trace (saved under `data/traces/` unless `--out`) |
| `infer` | `--trace <file>` (required) · `--out <file>` · `--json` | infer the per-event contract from a trace, print the schema tree |
| `check` | `--trace <file>` · `--url <ws\|demo>` · `--seconds 1-30` · `--contract <file>` · `--json` | replay OUT events against a live target, assert the contract (exit 1 on findings) |
| `chaos` | `--trace <file>` · `--url <ws\|demo>` · `--profile dupes\|disconnects\|reorder\|slow\|flood\|all` · `--seed <n>` · `--json` | chaos-replay with injections, then a coherence probe (exit 1 on findings) |
| `scenarios` | `--dir <path>` (default: bundled pack) · `--url <ws\|demo>` · `--json` | run scripted scenario JSONs (exit 1 if any fail) |
| `diff` | `<a.json> <b.json>` · `--json` | event set added/removed, count deltas, schema drift, frame delta |
| `golden promote` | `<trace>` (required) | promote a trace's inferred contract to the golden baseline (`data/golden.json`); prints trace, hash, event count |
| `golden show` | `--json` | print the current golden baseline — or `(no golden promoted yet)` |
| `golden check` | `--url <ws\|demo>` XOR `--demo` (exactly one) · `--seconds 1-30` · `--json` | record a FRESH session (never persisted) and compare its contract to the baseline: missing events (G001), unexpected events (G002), schema drift (G003); exit 1 on drift |
| `replay` | `<trace>` (required) · `--out <file>` | generate a standalone Node (CommonJS) replay script for every OUT frame (gaps capped at 500ms); prints to stdout, or writes `--out` + byte count |
| `demo` | — | record → infer → scenario → chaos against the fixture; golden-checks **SF001 + SC004** (and frame/contract counts); exit 1 on mismatch | 0, 1 |

### Scenario spec format (JSON)

```json
{
  "name": "reconnect-backlog",
  "steps": [
    { "do": "connect" },
    { "do": "send", "event": "join", "data": { "room": "lobby", "user": "u1" } },
    { "do": "expect", "event": "joined", "withinMs": 2000 },
    { "do": "disconnect" },
    { "do": "reconnect" },
    { "do": "send", "event": "join", "data": { "room": "lobby", "user": "u1", "since": 0 } },
    { "do": "expect", "event": "backlog", "withinMs": 2000 },
    { "do": "assertNoGaps", "field": "data.messages.seq" }
  ]
}
```

Steps: `connect` · `send` · `expect` · `disconnect` · `reconnect` · `waitFor` ·
`assertNoGaps` · `sleep(ms)` — each with a hard timeout; every step gets a ✓/✗ result.

## HTTP API

| Method | Path | Body / query | Response |
|---|---|---|---|
| GET | `/api/health` | — | `{ok, name, version, uptimeSec, tracesStored, lastVerdict}` |
| GET | `/api/report` | — | `{meta, traces[], last?, catalog[], golden}` — the UI's main data |
| POST | `/api/record` | `{url?` \| `"demo":true`, `seconds? 1-120}` | `RecordRun` (trace saved under `data/traces/`) |
| POST | `/api/infer` | `{trace}` | `{trace, contract}` |
| POST | `/api/check` | `{trace, url?` \| `"demo":true`, `seconds?}` | `CheckResult` (`perEvent[]`, `unknownEvents[]`, `findings[]`) |
| POST | `/api/chaos` | `{trace, url?` \| `"demo":true`, `profile`, `seed?}` | `ChaosResult` (`passes[]`, `findings[]`, `probe`) |
| POST | `/api/scenarios` | `{dir?` \| `"demo":true`, `url?}` | `ScenariosResult` (`results[]` with per-step ✓/✗) |
| POST | `/api/diff` | `{a, b}` | `DiffResult` (events added/removed, count deltas, schema drift) |
| GET | `/api/golden` | — | `{golden: GoldenRecord\|null, traces[]}` — read-only |
| POST | `/api/golden/promote` | `{trace}` | `{golden: GoldenRecord}` — history entry (does not change lastVerdict) |
| POST | `/api/golden/check` | `{url?` \| `"demo":true`, `seconds? 1-30}` | `GoldenCheckResult` (`verdict: match\|drift\|no-golden`, G001/G002/G003 findings; fresh session is NOT persisted) |
| GET | `/api/replay/:name` | — | `{name, filename, script}` — generated standalone Node replay script |
| GET | `/api/traces` | — | `{traces: TraceSummary[]}` |
| GET | `/api/traces/:name` | — | full `Trace` JSON |
| GET | `/api/history` | — | ring buffer (8) of server-run engine ops with full verdicts |
| GET | `/api/export` | `?format=json\|md\|csv` | last verdict as an attachment download (CSV = findings table: code,severity,title,test,evidence,fix) |
| GET | `/api/docs` | — | `{markdown, html}` — this document |
| * | `/api/*` (unknown) | — | JSON 404 with an endpoint hint |

Long ops are serialized server-side (one engine op at a time, fixture closed after
each) — the browser never opens a WebSocket itself.

**Persisted artifacts:** traces live under `data/traces/*.json`; the golden baseline
(v0.2.0) is the one new persisted artifact — `data/golden.json`, written only by
`golden promote` / `POST /api/golden/promote`. Golden checks record fresh sessions in
memory and never write traces.

## UI guide

Tabs: **Dashboard · Trace · Chaos · Scenarios · Diff · Golden · History · Docs**.

- **Dashboard** — target card (ws URL input + "use bundled demo server" + window length),
  `● Record`, `⌘ Infer schema`, `✓ Check contract`, `▶ Run scenarios`; stat tiles
  (traces stored, frames, contract events, last verdict); last-verdict card with findings
  and JSON/MD export.
- **Trace** — pick a stored trace → horizontal color-coded timeline (amber out / green in
  / gray info) + full frame table; `⌘ Infer schema` renders the contract tree per event.
- **Chaos** — trace + target + profile dropdown + seed → pass chips per profile,
  coherence-probe verdict banner, findings cards.
- **Scenarios** — run the pack (bundled or a directory) → per-scenario cards with a
  ✓/✗ checklist per step and timings.
- **Diff** — two traces → added/removed events, per-event count deltas, schema drift table.
- **Golden** — four cards: status (baseline trace, promoted-at, short hash, event count + contract
  tree, or `(no golden promoted yet)`), Promote (trace dropdown → `★ Promote to golden`), Check
  (Demo / ws:// URL mode + seconds → verdict banner: green ✓ match / red ✗ drift with counts /
  warning no-golden, plus added/removed lists, drift table and findings), and Replay (trace
  dropdown → generated Node replay script in a `<pre>` with a `⧉ Copy` button).
- **History** — the last 8 server ops; click one to inspect its full result JSON.
- **Docs** — this document, rendered.

## CLI ⇄ UI parity

| CLI | Workspace UI |
|---|---|
| `record --demo` | Dashboard `● Record` (demo pre-selected) |
| `infer --trace t.json` | Trace tab `⌘ Infer schema` / Dashboard `⌘ Infer schema` |
| `check --trace t.json --url demo` | Dashboard `✓ Check contract` |
| `chaos --profile all --seed 42` | Chaos tab `⚡ Chaos` |
| `scenarios --url demo` | Scenarios tab `▶ Run scenarios` |
| `diff a.json b.json` | Diff tab `⇄ Diff` |
| `golden promote t.json` | Golden tab `★ Promote to golden` |
| `golden show --json` | Golden tab status card |
| `golden check --demo --seconds 3` | Golden tab `✓ Run golden check` |
| `replay t.json` | Golden tab `⇊ Show replay script` |
| `demo` | the Dashboard flow pre-wired to the bundled fixture |

Both surfaces call the same engine modules — the UI is a viewer, never a second brain.

## Findings catalog

| Code | Severity | Catches | Fix recipe |
|---|---|---|---|
| SP001 | high | payload violates the inferred contract (path-level type mismatch) | align the payload to the contract or tighten the schema deliberately |
| SP002 | medium | event received that the contract never saw | add it to the contract or stop emitting it |
| SP003 | high | ack requested (ackId) but no `__ack` ever arrived | ack every ackId-carrying frame; check handler registration |
| SP004 | medium | ack arrived late or with `ok:false` | meet the 2s ack budget / return a proper failure envelope |
| SP005 | critical | connection dropped mid-replay | inspect server logs for crashes during the replayed exchange |
| SC001 | critical | server never accepts a reconnect after a forced drop | fix listener backlog / connection limits |
| SC002 | high | server stopped responding (no frames for 5s) | event-loop starvation — profile handlers |
| SC003 | critical | contract broken AFTER chaos (probe violations) | chaos found real state corruption — fix before shipping |
| SC004 | high | duplicate delivery double-applied (same ackId → new seq) | deduplicate by ackId / client message id for idempotent handlers |
| SC005 | medium | slow-consumer timeout during replay | add backpressure / buffering on the server side |
| SF001 | high | scenario step failed (expectation mismatch, backlog gap…) | read the failing step — usually a server behavior bug, not a flake |
| SF002 | high | scenario exceeded its total timeout | shrink steps or raise the step budget deliberately |
| SF003 | critical | connection refused by the target | wrong URL/port, or the server is down |
| G001 | critical | a golden-contract event never arrived from the fresh session | restore the event on the server — or re-promote the baseline if removed deliberately |
| G002 | medium | fresh session emitted an event the golden contract never saw | fold it into the spec + re-promote, or stop emitting it |
| G003 | high | a shared event's payload shape drifted from the golden contract | align the payload — or version the protocol and re-promote deliberately |

Golden demo outcome (bundled fixture, verified by `demo`, **exit 1 on mismatch**): **33 frames
(9 out / 22 in / 2 info)** · **5 contract events** · scenario `reconnect-backlog` **fails with
1 finding** (SF001 backlog gap — catching it is the point) · **1 × SC004** double-apply ·
coherence probe **ok**. The demo always proves **SF001 + SC004**; other catalog codes need
their own `check` / `chaos` / `scenarios` invocations.

## Limitations (honest)

- Wire format is **JSON text frames** only; binary / non-JSON frames are ignored.
- Inferred contracts are a **shallow** type merge (not full JSON Schema / OpenAPI).
- Requires a **reachable WebSocket** target (or the bundled in-process fixture).
- `npm run demo` golden-proves **SF001 + SC004**; other catalog codes need explicit
  `check` / `chaos` / `scenarios` runs.
- Traces under `data/` are runtime artifacts — gitignored; do not commit them.

## How it helps developers

1. **Contracts from reality** — the schema is inferred from what your server actually
   sends, so the spec can never drift from the implementation unnoticed.
2. **Chaos before customers** — reconnect storms, duplicate retries and bursts are
   injected on every run; the coherence probe tells you instantly if state corrupted.
3. **CI gate for realtime** — `check`/`chaos`/`scenarios` exit 1 on findings; wire them
   into CI against a containerized server and realtime regressions stop shipping.
4. **Release diffs** — `diff` two traces across releases and see exactly which events,
   payloads and schemas changed.
5. **Golden baselines** — promote one trace's contract to `data/golden.json`, then every
   `golden check` re-records a fresh session and diffs it against that baseline (G001/G002/G003)
   — protocol regressions surface even when you no longer have the original trace handy.

## What's new in v0.2.0

- **Golden baseline** (`src/engine/goldenbase.ts`): `golden promote <trace>` stores the trace's
  inferred contract as `data/golden.json`; `golden check --url <ws|demo>|--demo [--seconds n]`
  re-records a fresh session (never persisted) and compares: G001 critical missing events,
  G002 medium unexpected events, G003 high schema drift (reusing the exact `diff.ts` drift
  helpers). Exit 1 on drift; `golden show [--json]` prints the baseline.
- **Replay script export**: `replay <trace> [--out file]` (CLI) and `GET /api/replay/:name`
  generate a deterministic standalone Node (CommonJS) script that replays every OUT frame in
  recorded order — real inter-frame pacing capped at 500ms — logs every IN frame as JSON, and
  needs only your own `ws` install (SocketProof adds no dependency).
- **HTTP API**: `GET /api/golden`, `POST /api/golden/promote`, `POST /api/golden/check`,
  `GET /api/replay/:name`, and `/api/export?format=csv` (findings CSV).
- **Web UI**: new **Golden** tab (status / promote / check / replay cards) and a `⬇ CSV` export
  button on the Dashboard.
- History & verdicts now also record `golden-promote` (history-only) and `golden-check`
  (full verdict, sets lastVerdict like every other op).
