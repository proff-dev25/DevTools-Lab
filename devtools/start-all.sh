#!/usr/bin/env bash
# Convenience launcher for the DevTools Lab (each project remains standalone).
# Prefers bun when installed; otherwise uses npx tsx (matches each tool's npm scripts).
set -u
cd "$(dirname "$0")"

if command -v bun >/dev/null 2>&1; then
  RUNNER=(bun --hot)
else
  echo "ℹ️  bun not found — using npx tsx (install bun for faster starts: https://bun.sh)"
  RUNNER=(npx --yes tsx)
fi

for tool in envledger pageproof queuelens racebench cronatlas flagscope erroratlas timecop flakeguard backfillkit socketproof migrationrehearsal; do
  if [ ! -d "$tool/node_modules" ]; then
    echo "📦 installing $tool deps..."
    if command -v bun >/dev/null 2>&1; then
      (cd "$tool" && bun install)
    else
      (cd "$tool" && npm install)
    fi
  fi
  echo "▶ starting $tool (log: /tmp/$tool.log)"
  nohup "${RUNNER[@]}" "$tool/src/server/index.ts" > "/tmp/$tool.log" 2>&1 &
done

echo "✅ all tools started — hub at http://localhost:3000 , tools on ports 3101-3111 + 3114"
echo "   Open a tool UI directly: http://127.0.0.1:3101  (EnvLedger) …"
