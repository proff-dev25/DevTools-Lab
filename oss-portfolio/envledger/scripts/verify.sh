#!/usr/bin/env bash
# EnvLedger fixture verification — runs the real CLI against the real fixture.
# This is CI smoke verification (no test-framework files by design).
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$(pwd)
CLI="bun packages/cli/src/index.ts"
FIX="fixtures/demo-app"

echo "▶ scan (table)"
$CLI scan "$FIX" > /tmp/envledger-scan.txt
grep -q "ENV001" /tmp/envledger-scan.txt
grep -q "ENV006" /tmp/envledger-scan.txt
grep -q "ENV007" /tmp/envledger-scan.txt
echo "  ✓ planted rule ids present"

echo "▶ determinism"
$CLI scan "$FIX" --json > /tmp/el-a.json
$CLI scan "$FIX" --json > /tmp/el-b.json
cmp /tmp/el-a.json /tmp/el-b.json
echo "  ✓ byte-identical reports"

echo "▶ SARIF validity"
$CLI scan "$FIX" --sarif --out /tmp/envledger.sarif.json
node -e "const s=require('/tmp/envledger.sarif.json'); if (s.version!=='2.1.0'||s.runs[0].results.length!==18) process.exit(1); console.log('  ✓ SARIF 2.1.0 with', s.runs[0].results.length, 'results')"

echo "▶ audit gate"
set +e
$CLI audit "$FIX" --fail-on error >/dev/null 2>&1
GATE=$?
set -e
if [ "$GATE" -ne 1 ]; then echo "  ✗ expected exit 1, got $GATE"; exit 1; fi
echo "  ✓ gate exit 1"

echo "▶ baseline cycle"
rm -f /tmp/envledger.baseline.json
$CLI audit "$FIX" --fail-on error --update-baseline --baseline /tmp/envledger.baseline.json >/dev/null 2>&1
$CLI audit "$FIX" --fail-on error --baseline /tmp/envledger.baseline.json >/dev/null 2>&1
if [ $? -ne 0 ]; then echo "  ✗ baseline-filtered audit did not exit 0"; exit 1; fi
echo "  ✓ baseline filters all known debt"

echo "▶ zod codegen compiles + parses"
$CLI codegen "$FIX" -o "$FIX/env.schema.ts" >/dev/null
cd "$ROOT/$FIX"
DATABASE_URL=postgres://u:p@localhost:5432/db \
JWT_SECRET=y STRIPE_KEY=z REDIS_URL=redis://localhost:6379 \
NEXT_PUBLIC_API_URL=https://api.example.com PORT=3000 MAX_RETRIES=3 NODE_ENV=development \
  bun -e "const {env}=await import('./env.schema.ts'); if (env.PORT!==3000||env.MAX_RETRIES!==3) process.exit(1); console.log('  ✓ env parsed:', env.PORT, env.MAX_RETRIES)"
cd "$ROOT"
rm -f "$FIX/env.schema.ts"

echo "▶ snapshot + diff drift detection"
$CLI snapshot "$FIX" -o /tmp/envledger.snapshot.json >/dev/null
echo "NEW_VAR=1" >> "$FIX/.env.example"
set +e
$CLI diff "$FIX" --against /tmp/envledger.snapshot.json >/dev/null 2>&1
DRIFT=$?
set -e
sed -i '/NEW_VAR=1/d' "$FIX/.env.example"
if [ "$DRIFT" -ne 1 ]; then echo "  ✗ diff did not detect drift"; exit 1; fi
$CLI diff "$FIX" --against /tmp/envledger.snapshot.json >/dev/null 2>&1
if [ $? -ne 0 ]; then echo "  ✗ clean diff did not exit 0"; exit 1; fi
echo "  ✓ snapshot + drift diff"

echo "✅ envledger fixture verification passed"
