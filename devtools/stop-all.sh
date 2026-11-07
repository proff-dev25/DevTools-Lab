#!/usr/bin/env bash
cd "$(dirname "$0")"
# Match both absolute and relative command forms, parents and fixture children.
pkill -f "devtools/envledger/src/server" 2>/dev/null
pkill -f "devtools/pageproof/src/server" 2>/dev/null
pkill -f "devtools/queuelens/src/server" 2>/dev/null
pkill -f "devtools/racebench/src/server" 2>/dev/null
pkill -f "devtools/pageproof/fixtures" 2>/dev/null
pkill -f "devtools/racebench/fixtures" 2>/dev/null
pkill -f "bun --hot envledger/src/server" 2>/dev/null
pkill -f "bun --hot pageproof/src/server" 2>/dev/null
pkill -f "bun --hot queuelens/src/server" 2>/dev/null
pkill -f "bun --hot racebench/src/server" 2>/dev/null
pkill -f "bun pageproof/src/server" 2>/dev/null
pkill -f "bun src/server/index.ts" 2>/dev/null
pkill -f "fixtures/demo-api/server.ts" 2>/dev/null
pkill -f "fixtures/demo-races/server.ts" 2>/dev/null
sleep 1
echo "🛑 all devtools servers stopped (ports 3101-3104, fixtures 3112-3113)"
