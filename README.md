## How to run

---
1. Hub
```
cd "untitled folder/open-src"
npm install
npm run dev
# → http://localhost:3000
```
---

2. All 12 tools
```
cd "untitled folder/open-src/devtools"
bash start-all.sh    # logs: /tmp/<tool>.log
bash stop-all.sh     # stop all
```
---

3. One tool
```
cd "untitled folder/open-src/devtools/envledger"   # or any tool folder
npm install
npm run demo         # CLI against fixture
npm run dev          # UI + API — e.g. http://127.0.0.1:3101
```