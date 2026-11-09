#!/usr/bin/env bash
# Convenience launcher for the DevTools Lab (sandbox only — each project is standalone).
set -u
cd "$(dirname "$0")"

for tool in envledger pageproof queuelens racebench cronatlas flagscope erroratlas timecop flakeguard backfillkit socketproof migrationrehearsal; do
  if [ ! -d "$tool/node_modules" ]; then
    echo "📦 installing $tool deps..."
    (cd "$tool" && bun install)
  fi
  echo "▶ starting $tool (log: /tmp/$tool.log)"
  nohup bun --hot "$tool/src/server/index.ts" > "/tmp/$tool.log" 2>&1 &
done

echo "✅ all tools started — hub at / , tools on ports 3101-3111 + 3114"
