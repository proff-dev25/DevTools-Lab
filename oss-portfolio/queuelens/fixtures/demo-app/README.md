# Fixture: demo-app (deliberately broken queue topology)

Scanned statically by QueueLens — **never executed**. Every planted bug maps to a rule:

| # | Planted bug | Where | Rule | Severity |
|---|---|---|---|---|
| 1 | worker for `invoice-queue`, nothing publishes to it | src/workers.ts | QL001 | warning |
| 2 | `sms-queue` jobs enqueued, no worker | src/producers.ts | QL002 | error |
| 3 | publish to `payments-exchange`, never asserted/bound | src/rabbit.ts | QL002 | error |
| 4 | email worker without `.on('failed')` | src/workers.ts | QL003 | error |
| 5 | email worker without `.on('error')` | src/workers.ts | QL004 | error |
| 6 | `attempts: 10` without backoff (`run-report`) | src/producers.ts | QL005 | warning |
| 7 | report-queue has no `removeOnFail` anywhere | src/producers.ts + workers.ts | QL006 | info |
| 8 | repeatable `*/5 * * * *` without jobId | src/producers.ts | QL007 | warning |
| 9 | repeatable `5,35 * * * *` without jobId | src/producers.ts | QL007 | warning |
| 10 | patterns `*/5` and `5,35` overlap in the 7-day simulation | src/producers.ts | QL008 | warning |
| 11 | enqueue to `notificaton-queue` (typo of `notification-queue`) | src/producers.ts | QL009 | warning |
| 12 | rabbit `consume()` with no `channel.prefetch` anywhere | src/rabbit.ts | QL010 | info |

Healthy parts (must produce NO findings): email happy path (attempts 3 + exponential backoff + removeOnComplete/removeOnFail), notification-queue worker (fully handled), report-queue worker presence, orders-exchange → orders-audit bind + consume + publish.

## Verified output (actual, from `queuelens scan fixtures/demo-app --json`)

```
summary: { errors: 4, warnings: 7, info: 2, total: 13 }
QL001 warning ×2  (invoice-queue worker, audit-trail consume)
QL002 error   ×2  (sms-queue, payments-exchange)
QL003 error   ×1  (email worker)
QL004 error   ×1  (email worker)
QL005 warning ×1  (run-report attempts 10)
QL006 info    ×1  (report-queue retention)
QL007 warning ×2  (two repeatables without jobId)
QL008 warning ×1  (*/5 × 5,35 overlap — 2016 minutes in 7 days)
QL009 warning ×1  (notificaton-queue → notification-queue)
QL010 info    ×1  (no prefetch)
```

## Reproduce

```bash
bun packages/cli/src/index.ts scan fixtures/demo-app            # table
bun packages/cli/src/index.ts scan fixtures/demo-app --json     # machine
bun packages/cli/src/index.ts audit fixtures/demo-app --fail-on error; echo $?   # → 1
bun packages/cli/src/index.ts graph fixtures/demo-app --format dot
```

Determinism: two consecutive `scan --json` runs are byte-identical (fixed 7-day cron window).
