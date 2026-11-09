#!/usr/bin/env bash
# QueueLens fixture verification — runs the real CLI against the real fixture.
set -euo pipefail
cd "$(dirname "$0")/.."
CLI="bun packages/cli/src/index.ts"
FIX="fixtures/demo-app"

echo "▶ scan (table)"
$CLI scan "$FIX" > /tmp/ql-scan.txt
for id in QL001 QL002 QL003 QL004 QL005 QL006 QL007 QL008 QL009 QL010; do
  grep -q "$id" /tmp/ql-scan.txt || { echo "  ✗ missing $id"; exit 1; }
  echo "  ✓ $id fired"
done

echo "▶ determinism"
$CLI scan "$FIX" --json > /tmp/ql-a.json
$CLI scan "$FIX" --json > /tmp/ql-b.json
cmp /tmp/ql-a.json /tmp/ql-b.json
echo "  ✓ byte-identical reports"

echo "▶ expected counts"
node -e "
const r = require('/tmp/ql-a.json');
const s = r.summary;
if (!(s.errors===4 && s.warnings===7 && s.info===2 && s.total===13)) {
  console.error('  ✗ summary mismatch', JSON.stringify(s)); process.exit(1);
}
console.log('  ✓ summary', JSON.stringify(s));
if (r.graph.nodes.length !== 6 || r.graph.workers.length !== 6 || r.graph.producers.length !== 8 || r.graph.bindings.length !== 1) {
  console.error('  ✗ graph shape mismatch'); process.exit(1);
}
console.log('  ✓ graph shape ok');
"

echo "▶ SARIF validity"
$CLI scan "$FIX" --sarif --out /tmp/ql.sarif.json
node -e "const s=require('/tmp/ql.sarif.json'); if (s.version!=='2.1.0'||s.runs[0].results.length!==13) process.exit(1); console.log('  ✓ SARIF 2.1.0 with', s.runs[0].results.length, 'results')"

echo "▶ audit gate"
set +e
$CLI audit "$FIX" --fail-on error >/dev/null 2>&1
GATE=$?
set -e
if [ "$GATE" -ne 1 ]; then echo "  ✗ expected gate exit 1, got $GATE"; exit 1; fi
echo "  ✓ gate exit 1"

echo "▶ baseline cycle"
rm -f /tmp/ql-verify.baseline.json
$CLI audit "$FIX" --fail-on error --update-baseline --baseline /tmp/ql-verify.baseline.json >/dev/null 2>&1 || true
$CLI audit "$FIX" --fail-on error --baseline /tmp/ql-verify.baseline.json >/dev/null 2>&1
if [ $? -ne 0 ]; then echo "  ✗ baseline-filtered audit did not exit 0"; exit 1; fi
echo "  ✓ baseline filters all known debt"

echo "▶ graph export"
$CLI graph "$FIX" --format dot --out /tmp/ql.dot
grep -q "digraph queuelens" /tmp/ql.dot
grep -q "email-queue" /tmp/ql.dot
$CLI graph "$FIX" --format json --out /tmp/ql-graph.json
node -e "const g=require('/tmp/ql-graph.json'); if(!g.nodes||!g.workers||!g.producers||!g.bindings) process.exit(1); console.log('  ✓ DOT + JSON graph exports')"
echo "  ✓ dot export valid"

echo "▶ probe graceful failure (no Redis on :6399)"
set +e
$CLI probe --redis redis://127.0.0.1:6399 >/dev/null 2>/tmp/ql-probe-err.txt
PR=$?
set -e
if [ "$PR" -ne 2 ]; then echo "  ✗ expected probe exit 2, got $PR"; exit 1; fi
grep -q "Cannot reach Redis" /tmp/ql-probe-err.txt || { echo "  ✗ missing friendly probe error"; exit 1; }
echo "  ✓ probe exit 2 with friendly message"

echo "✅ queuelens fixture verification passed"
