#!/usr/bin/env bash
# RaceBench fixture verification — starts the fixture, runs scenarios, asserts results.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$(pwd)
CLI="bun packages/cli/src/index.ts"
PORT=3102

cleanup() {
  pkill -f "racebench/fixtures/demo-api/src/server.ts" 2>/dev/null || pkill -f "src/server.ts --port $PORT" 2>/dev/null || true
}
trap cleanup EXIT

echo "▶ start fixture on :$PORT"
cd "$ROOT/fixtures/demo-api"
(bun src/server.ts --port $PORT > /tmp/racebench-verify-fixture.log 2>&1 &)
cd "$ROOT"
for i in $(seq 1 30); do
  if curl -s -o /dev/null "http://localhost:$PORT/api/health"; then break; fi
  sleep 0.3
done

echo "▶ run scenarios (gate must exit 1)"
set +e
$CLI run --config racebench.scenarios.json --json --out /tmp/rb-verify.json
GATE=$?
set -e
if [ "$GATE" -ne 1 ]; then echo "  ✗ expected gate exit 1, got $GATE"; exit 1; fi
for id in RB001 RB002 RB003 RB004; do
  grep -q "\"$id\"" /tmp/rb-verify.json || { echo "  ✗ missing $id"; exit 1; }
  echo "  ✓ $id fired"
done

echo "▶ verdict map (planted fail, controls pass)"
node -e "
const r = require('/tmp/rb-verify.json');
const verdict = (n) => r.scenarios.find(s => s.name === n).invariants.every(i => i.status === 'pass') ? 'pass' : 'fail';
const expect = {
  'coupon-redeem-lost-update': 'fail',
  'coupon-redeem-atomic': 'pass',
  'receipt-uniqueness-races': 'fail',
  'receipt-uniqueness-safe': 'pass',
  'transfer-overdraft': 'fail',
  'enqueue-sequence-monotonicity': 'fail',
};
let ok = true;
for (const [name, want] of Object.entries(expect)) {
  const got = verdict(name);
  if (got !== want) { console.error('  ✗', name, 'expected', want, 'got', got); ok = false; }
  else console.log('  ✓', name, '→', got);
}
process.exit(ok ? 0 : 1);
"

echo "▶ determinism (three runs → identical verdicts)"
for i in 1 2; do
  $CLI run --config racebench.scenarios.json --json --out /tmp/rb-v$i.json >/dev/null 2>&1 || true
done
node -e "
const ids = (f) => JSON.stringify(require(f).findings.map(x => x.id + '|' + (x.scenario || '')));
if (ids('/tmp/rb-verify.json') !== ids('/tmp/rb-v1.json') || ids('/tmp/rb-v1.json') !== ids('/tmp/rb-v2.json')) {
  console.error('  ✗ findings differ across runs'); process.exit(1);
}
console.log('  ✓ identical findings across 3 runs');
"

echo "▶ positive control only"
set +e
$CLI run --config racebench.scenarios.json --only coupon-redeem-atomic >/dev/null 2>&1
PC=$?
set -e
if [ "$PC" -ne 0 ]; then echo "  ✗ positive control failed"; exit 1; fi
echo "  ✓ positive control exit 0"

echo "▶ audit mode (4 RB005)"
set +e
$CLI audit fixtures/demo-app --json --out /tmp/rb-audit.json
AUD=$?
set -e
if [ "$AUD" -ne 1 ]; then echo "  ✗ expected audit exit 1, got $AUD"; exit 1; fi
node -e "
const r = require('/tmp/rb-audit.json');
const unguarded = r.audit.routes.filter(rt => !rt.guarded);
const guarded = r.audit.routes.filter(rt => rt.guarded);
if (unguarded.length !== 4 || guarded.length !== 3) {
  console.error('  ✗ audit counts wrong', unguarded.length, guarded.length); process.exit(1);
}
console.log('  ✓ 4 unguarded → RB005, 3 guarded with signals');
"

echo "▶ SARIF validity"
$CLI run --config racebench.scenarios.json --sarif --out /tmp/rb-verify.sarif.json >/dev/null 2>&1 || true
node -e "const s=require('/tmp/rb-verify.sarif.json'); if (s.version!=='2.1.0'||s.runs[0].results.length!==4) process.exit(1); console.log('  ✓ SARIF 2.1.0 with', s.runs[0].results.length, 'results')"

echo "▶ baseline cycle"
rm -f /tmp/rb-verify.baseline.json
$CLI run --config racebench.scenarios.json --update-baseline --baseline /tmp/rb-verify.baseline.json >/dev/null 2>&1 || true
set +e
$CLI run --config racebench.scenarios.json --baseline /tmp/rb-verify.baseline.json >/dev/null 2>&1
BC=$?
set -e
if [ "$BC" -ne 0 ]; then echo "  ✗ baseline-filtered run did not exit 0"; exit 1; fi
echo "  ✓ baseline filters all known findings"

echo "✅ racebench fixture verification passed"
