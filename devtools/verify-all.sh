#!/usr/bin/env bash
# Run golden demos for all 12 tools. Exit 1 if any mismatch.
set -u
cd "$(dirname "$0")"
fail=0
for tool in envledger pageproof queuelens racebench cronatlas flagscope erroratlas timecop flakeguard backfillkit socketproof migrationrehearsal; do
  if [ ! -d "$tool/node_modules" ]; then
    echo "📦 installing $tool deps..."
    if command -v bun >/dev/null 2>&1; then (cd "$tool" && bun install); else (cd "$tool" && npm install); fi
  fi
  echo "▶ $tool demo..."
  if (cd "$tool" && npm run demo >/tmp/devtools-demo-$tool.log 2>&1); then
    echo "  ✓ $tool"
  else
    echo "  ✗ $tool — see /tmp/devtools-demo-$tool.log"
    fail=1
  fi
done
if [ "$fail" -eq 0 ]; then
  echo "✅ all 12 golden demos passed"
  exit 0
fi
echo "✗ one or more golden demos failed"
exit 1
