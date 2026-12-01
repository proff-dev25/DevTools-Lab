#!/usr/bin/env bash
cd "$(dirname "$0")"
# Match both absolute and relative command forms, parents and fixture children.
pkill -f "devtools/envledger/src/server" 2>/dev/null
pkill -f "devtools/pageproof/src/server" 2>/dev/null
pkill -f "devtools/queuelens/src/server" 2>/dev/null
pkill -f "devtools/racebench/src/server" 2>/dev/null
pkill -f "devtools/pageproof/fixtures" 2>/dev/null
pkill -f "devtools/racebench/fixtures" 2>/dev/null
pkill -f "devtools/cronatlas/src/server" 2>/dev/null
pkill -f "devtools/flagscope/src/server" 2>/dev/null
pkill -f "devtools/erroratlas/src/server" 2>/dev/null
pkill -f "devtools/timecop/src/server" 2>/dev/null
pkill -f "devtools/flakeguard/src/server" 2>/dev/null
pkill -f "devtools/backfillkit/src/server" 2>/dev/null
pkill -f "devtools/socketproof/src/server" 2>/dev/null
pkill -f "devtools/migrationrehearsal/src/server" 2>/dev/null
pkill -f "devtools/socketproof/fixtures" 2>/dev/null
pkill -f "bun --hot envledger/src/server" 2>/dev/null
pkill -f "bun --hot pageproof/src/server" 2>/dev/null
pkill -f "bun --hot queuelens/src/server" 2>/dev/null
pkill -f "bun --hot racebench/src/server" 2>/dev/null
pkill -f "bun --hot cronatlas/src/server" 2>/dev/null
pkill -f "bun --hot flagscope/src/server" 2>/dev/null
pkill -f "bun --hot erroratlas/src/server" 2>/dev/null
pkill -f "bun --hot timecop/src/server" 2>/dev/null
pkill -f "bun --hot flakeguard/src/server" 2>/dev/null
pkill -f "bun --hot backfillkit/src/server" 2>/dev/null
pkill -f "bun --hot socketproof/src/server" 2>/dev/null
pkill -f "bun --hot migrationrehearsal/src/server" 2>/dev/null
pkill -f "bun pageproof/src/server" 2>/dev/null
pkill -f "bun src/server/index.ts" 2>/dev/null
pkill -f "tsx .*src/server/index.ts" 2>/dev/null
pkill -f "tsx.*/src/server/index.ts" 2>/dev/null
pkill -f "npx.*tsx.*src/server" 2>/dev/null
pkill -f "fixtures/demo-api/server.ts" 2>/dev/null
pkill -f "fixtures/demo-races/server.ts" 2>/dev/null
sleep 1
echo "🛑 all devtools servers stopped (ports 3101-3111 + 3114, fixtures 3112-3113)"
