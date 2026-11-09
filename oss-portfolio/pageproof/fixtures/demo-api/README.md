# Fixture: demo-api (deliberately buggy pagination)

Five endpoints; two are **positive controls** (correct and must pass), three carry planted bugs.
PageProof must catch every planted bug on every run. Verified findings (5 consecutive probe runs,
fresh and warm servers):

```
summary: { errors: 10, warnings: 3, info: 0, total: 13 }
PP001 products — duplicate items across pages (per-page tie shuffle)
PP002 products — union of walk ≠ total 60
PP003 products — instability under mutation (head-insert shifts offset windows)
PP004 orders   — same cursor served twice → different window (repeat-streak state)
PP005 products — tie-break audit: limit 10 vs 11 sequences diverge
PP006 ×5 — products page=-1, products page=abc, orders cursor=zzz, legacy page=-1, legacy page=abc (all 500)
PP007 ×3 — products limit=0, orders limit=0, legacy limit=0 (200 + empty page)
```

Positive controls (must show zero findings): `items (offset, correct)`, `items-keyset (cursor, correct)`.

## Endpoint map

| Endpoint | Behavior |
|---|---|
| `GET /api/items?page&limit` | ✅ correct offset: sort `(createdAt, id)`, validated input, `meta.total` |
| `GET /api/products?page&limit` | 🐛 offset with per-page-seeded tie shuffle, no validation (`page<0`/NaN → 500, `limit=0` → 200 []) |
| `GET /api/orders?cursor&limit` | 🐛 cursor with repeat-streak shift (same cursor consecutively → different window), garbage cursor → 500, `limit=0` → 200 [] |
| `GET /api/items/keyset?cursor&limit` | ✅ correct keyset: `id > cursor`, validated, garbage cursor → 400 |
| `GET /api/legacy?page&limit` | 🐛 offset with stable order but no validation (`page<0`/NaN → 500, `limit=0` → 200 []) |
| `POST /api/__test__/mutate` | inserts `aa-mutation-probe` at array head (sorts first) |
| `DELETE /api/__test__/mutate/aa-mutation-probe` | removes it |

## Why determinism is engineered

- products: ties shuffle with a seed derived from `page` only → same unstable order every walk.
- orders: shift applies only on **consecutive** same-`(cursor,limit)` requests (the soundness
  suite's replay pattern) — forward walks never trigger it, on fresh or warm servers.

## Reproduce

```bash
bun src/server.ts --port 3101
cd ../.. && bun packages/cli/src/index.ts probe --config pageproof.config.json
bun packages/cli/src/index.ts probe --config pageproof.config.json --only "items (offset, correct)"  # exit 0
```
