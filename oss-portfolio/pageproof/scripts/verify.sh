#!/usr/bin/env bash
# PageProof fixture verification — starts the fixture, probes it, asserts results.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$(pwd)
CLI="bun packages/cli/src/index.ts"
PORT=3101

cleanup() {
  pkill -f "pageproof/fixtures/demo-api/src/server.ts" 2>/dev/null || pkill -f "src/server.ts --port $PORT" 2>/dev/null || true
}
trap cleanup EXIT

echo "▶ start fixture on :$PORT"
cd "$ROOT/fixtures/demo-api"
(bun src/server.ts --port $PORT > /tmp/pageproof-verify-fixture.log 2>&1 &)
cd "$ROOT"
for i in $(seq 1 30); do
  if curl -s -o /dev/null "http://localhost:$PORT/api/health" 2>/dev/null || curl -s -o /dev/null "http://localhost:$PORT/api/items?limit=1"; then break; fi
  sleep 0.3
done

echo "▶ probe (gate must exit 1)"
set +e
$CLI probe --config pageproof.config.json --json --out /tmp/pp-verify.json
GATE=$?
set -e
if [ "$GATE" -ne 1 ]; then echo "  ✗ expected gate exit 1, got $GATE"; exit 1; fi
for id in PP001 PP002 PP003 PP004 PP005 PP006 PP007; do
  grep -q "\"$id\"" /tmp/pp-verify.json || { echo "  ✗ missing $id"; exit 1; }
  echo "  ✓ $id fired"
done

echo "▶ positive control (correct endpoints must pass)"
set +e
$CLI probe --config pageproof.config.json --only "items (offset, correct)" >/dev/null 2>&1
PC=$?
set -e
if [ "$PC" -ne 0 ]; then echo "  ✗ positive control failed"; exit 1; fi
echo "  ✓ positive control exit 0"

echo "▶ determinism (two probes → identical findings)"
$CLI probe --config pageproof.config.json --json --out /tmp/pp-v1.json >/dev/null 2>&1 || true
$CLI probe --config pageproof.config.json --json --out /tmp/pp-v2.json >/dev/null 2>&1 || true
node -e "
const a = require('/tmp/pp-v1.json').findings.map(f => f.id + '|' + f.target);
const b = require('/tmp/pp-v2.json').findings.map(f => f.id + '|' + f.target);
if (JSON.stringify(a) !== JSON.stringify(b)) { console.error('  ✗ findings differ'); process.exit(1); }
console.log('  ✓ identical findings across runs');
"

echo "▶ SARIF validity"
$CLI probe --config pageproof.config.json --sarif --out /tmp/pp-verify.sarif.json >/dev/null 2>&1 || true
node -e "const s=require('/tmp/pp-verify.sarif.json'); if (s.version!=='2.1.0'||s.runs[0].results.length!==13) process.exit(1); console.log('  ✓ SARIF 2.1.0 with', s.runs[0].results.length, 'results')"

echo "▶ baseline cycle"
rm -f /tmp/pp-verify.baseline.json
$CLI probe --config pageproof.config.json --update-baseline --baseline /tmp/pp-verify.baseline.json >/dev/null 2>&1 || true
set +e
$CLI probe --config pageproof.config.json --baseline /tmp/pp-verify.baseline.json >/dev/null 2>&1
BC=$?
set -e
if [ "$BC" -ne 0 ]; then echo "  ✗ baseline-filtered probe did not exit 0"; exit 1; fi
echo "  ✓ baseline filters all known findings"

echo "✅ pageproof fixture verification passed"
