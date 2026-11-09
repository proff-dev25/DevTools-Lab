# Fixture: demo-app (audit-mode corpus)

Scanned statically by `racebench audit fixtures/demo-app` — **never executed**.
7 mutating routes: 4 unguarded (RB005), 3 guarded with detectable signals.

## Verified output (actual)

```
summary: { errors: 0, warnings: 4, info: 0, total: 4 }
UNGUARDED → RB005: POST /orders, PUT /profile/:id, PATCH /cart/:id, DELETE /comments/:id
GUARDED   → PUT /docs/:id        (signals: if-match, etag)
GUARDED   → POST /users          (signals: upsert / ON CONFLICT)
GUARDED   → POST /webhooks/stripe (signals: idempotency-key)
```

## Reproduce

```bash
bun packages/cli/src/index.ts audit fixtures/demo-app            # table, exit 1 (fail-on warning)
bun packages/cli/src/index.ts audit fixtures/demo-app --json     # machine
```
