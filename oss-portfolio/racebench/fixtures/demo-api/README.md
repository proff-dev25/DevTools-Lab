# Fixture: demo-api (deliberately planted races)

Six burst-relevant endpoints; four carry planted races, two are positive controls. The
capture-before-await pattern makes failures deterministic. Verified over 3 consecutive runs:

```
summary: { errors: 4, warnings: 0, info: 0, total: 4 }
RB001 coupon-redeem-lost-update   — 50×2xx but redeemedCount = 1 (all wrote current + 1)
RB002 receipt-uniqueness-races    — "rc-1" returned 50× (captured counter)
RB003 transfer-overdraft          — balance = -200 (stale check, real decrements)
RB004 enqueue-sequence-monotonicity — seq 1 repeated (#0:1 → #1:1 → …)

Positive controls (must PASS):
coupon-redeem-atomic              — redeemedCount = 50 ✓
receipt-uniqueness-safe           — 50 unique receipt ids ✓
```

## Endpoint map

| Endpoint | Behavior |
|---|---|
| `POST /api/reset` | reseeds coupon SAVE20, receipt counter, balance 50, empty events |
| `POST /api/coupon/redeem` | 🐛 captured read → `sleep(30)` → `redeemedCount = current + 1` |
| `POST /api/coupon/redeem-atomic` | ✅ synchronous `+= 1` |
| `GET /api/coupons/:code` | `{code, redeemedCount}` |
| `POST /api/receipts` | 🐛 captured counter → `sleep(20)` → same `receiptId` for all |
| `POST /api/receipts-safe` | ✅ synchronous unique ids |
| `POST /api/transfer` | 🐛 guard reads stale balance → `sleep(25)` → decrements CURRENT balance |
| `GET /api/account` | `{balance}` |
| `POST /api/enqueue` | 🐛 captured seq → `sleep(15)` → duplicate sequence numbers |
| `GET /api/events` | `{events: [{seq}]}` in insertion order |
| `GET /api/health` | `{ok: true}` |

## Reproduce

```bash
bun src/server.ts --port 3102
cd ../.. && bun packages/cli/src/index.ts run --config racebench.scenarios.json          # exit 1
bun packages/cli/src/index.ts run --config racebench.scenarios.json --only coupon-redeem-atomic   # exit 0
```

Determinism: findings identical across runs; offsets/durations vary and never affect verdicts.
