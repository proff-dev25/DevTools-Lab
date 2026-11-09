# Fixture: demo-app (deliberately broken)

This fixture is EnvLedger's verification corpus. Every planted bug maps to a rule; the engine must
catch all of them on every run. It is **scanned**, never executed.

## Planted bugs → expected findings

| # | Planted bug | Where | Rule | Severity |
|---|---|---|---|---|
| 1 | `REDIS_URL` used in code, declared nowhere | src/server.ts | ENV001 | error |
| 2 | `NEXT_PUBLIC_API_URL` used in code, declared nowhere | src/client.ts | ENV001 | error |
| 3 | `CACHE_URL` declared in compose, never used | docker-compose.yml | ENV002 | warning |
| 4 | `DEPLOY_TOKEN` declared in CI env, never used | .github/workflows/deploy.yml | ENV002 | warning |
| 5 | `SLACK_WEBHOOK` declared in CI env, never used | .github/workflows/deploy.yml | ENV002 | warning |
| 6 | `NODE_VERSION` ARG declared, never used | Dockerfile | ENV002 | warning |
| 7 | `FEATURE_X` declared in .env.example, never used | .env.example | ENV002 | warning |
| 8 | `STRIPE_KEY` used, declared only in .env, missing from .env.example | src/payments.ts | ENV003 | error |
| 9 | `PORT` used, declared in .env, missing from .env.example | src/server.ts | ENV003 | error |
| 10 | `NODE_ENV` used, declared in Dockerfile, missing from .env.example | src/worker.ts | ENV003 | error |
| 11 | `SLACK_WEBHOOK` literal webhook URL committed in workflow | .github/workflows/deploy.yml | ENV004 | warning |
| 12 | `JWT_SECRET` literal value in .env (info-level hygiene) | .env | ENV004 | info |
| 13 | `STRIPE_KEY` literal value in .env (info-level hygiene) | .env | ENV004 | info |
| 14 | type-guessable: `DATABASE_URL` (url), `MAX_RETRIES` (int), `PORT` (int) | various | ENV005 | info ×3 |
| 15 | `DATABASE_URL` has different values in .env vs compose | docker-compose.yml | ENV006 | warning |
| 16 | `PORT` declared empty in .env but used in code | .env | ENV007 | warning |

Healthy parts (must produce NO findings): `NODE_ENV` consumption in worker.ts, `MAX_RETRIES`
declared + used, compose service wiring, workflow step structure.

## Verified output (actual, from `envledger scan fixtures/demo-app --json`)

```
summary: { errors: 5, warnings: 8, info: 5, total: 18 }
ENV001 error   Used but never declared: NEXT_PUBLIC_API_URL
ENV001 error   Used but never declared: REDIS_URL
ENV002 warning Declared but never used: CACHE_URL
ENV002 warning Declared but never used: DEPLOY_TOKEN
ENV002 warning Declared but never used: FEATURE_X
ENV002 warning Declared but never used: NODE_VERSION
ENV002 warning Declared but never used: SLACK_WEBHOOK
ENV003 error   Missing from .env.example: NODE_ENV
ENV003 error   Missing from .env.example: PORT
ENV003 error   Missing from .env.example: STRIPE_KEY
ENV004 warning Possible committed secret: SLACK_WEBHOOK
ENV004 info    Secret value present in .env   (JWT_SECRET)
ENV004 info    Secret value present in .env   (STRIPE_KEY)
ENV005 info    Type-guessable: DATABASE_URL (url) / MAX_RETRIES (int) / PORT (int)
ENV006 warning Conflicting values for DATABASE_URL
ENV007 warning PORT is empty in .env but used in code
```

`ENV008` (no .env.example) is intentionally not triggered here — the fixture HAS an example file.

## Reproduce

```bash
bun packages/cli/src/index.ts scan fixtures/demo-app            # table
bun packages/cli/src/index.ts scan fixtures/demo-app --json     # machine
bun packages/cli/src/index.ts audit fixtures/demo-app --fail-on error; echo $?   # → 1
```

Determinism: two consecutive `scan --json` runs are byte-identical.
