/**
 * PageProof fixture API — deliberately buggy pagination endpoints.
 * Every planted bug is caught by a specific PageProof invariant (see README.md).
 *
 * Run: bun src/server.ts --port 3101
 */
import express, { type Request, type Response } from 'express';

const args = process.argv.slice(2);
const portFlag = args.indexOf('--port');
const PORT = portFlag >= 0 ? Number(args[portFlag + 1]) : 3101;

interface Item {
  id: string;
  name: string;
  createdAt: string;
}

/** 60 items; every 3 share a createdAt → deliberate sort-key ties. */
const ITEMS: Item[] = Array.from({ length: 60 }, (_, i) => {
  const n = i + 1;
  return {
    id: `it-${String(n).padStart(3, '0')}`,
    name: `Item ${n}`,
    createdAt: new Date(Date.UTC(2025, 0, 1) + Math.floor(i / 3) * 1000).toISOString(),
  };
});

const STABLE = (a: Item, b: Item): number =>
  a.createdAt === b.createdAt ? (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    : a.createdAt < b.createdAt ? -1 : 1;

/** mulberry32 seeded PRNG — deterministic per seed. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let requestCounter = 0;

const app = express();
app.use(express.json());

const intOr = (v: unknown, fallback: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

// ── CORRECT offset pagination (positive control) ─────────────────────────────
app.get('/api/items', (req: Request, res: Response) => {
  requestCounter++;
  const page = intOr(req.query.page, 1);
  const limit = intOr(req.query.limit, 10);
  if (!Number.isInteger(page) || page < 1) return res.status(400).json({ error: 'page must be an integer >= 1' });
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) return res.status(400).json({ error: 'limit must be 1..1000' });
  const sorted = [...ITEMS].sort(STABLE);
  const slice = sorted.slice((page - 1) * limit, page * limit);
  return res.json({ items: slice, meta: { total: ITEMS.length, page, limit } });
});

// ── BUGGY offset pagination: unstable tie order + no validation ──────────────
app.get('/api/products', (req: Request, res: Response) => {
  requestCounter++;
  const page = Number(req.query.page ?? 1);
  const limit = Number(req.query.limit ?? 10);
  if (page < 0 || Number.isNaN(page)) throw new Error('invalid page'); // → 500 (PP006)
  // Ties shuffle with a PER-PAGE seed (no wall-clock/counter): every walk hits the
  // same unstable ordering → deterministic findings for a nondeterministic bug.
  const rand = rng((page * 104729) >>> 0);
  const sorted = [...ITEMS].sort((a, b) => {
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
    return rand() > 0.5 ? 1 : -1; // ties shuffle per page (PP005, PP001, PP002)
  });
  const slice = sorted.slice((page - 1) * limit, page * limit);
  return res.json({ items: slice, meta: { total: ITEMS.length } });
});

// ── BUGGY cursor pagination: non-idempotent windows ──────────────────────────
// Re-requesting the SAME cursor consecutively returns a different window each
// time (real-world cache/state poisoning bug class). Walks that move forward
// never trigger the shift, so probes stay deterministic on fresh AND warm servers.
let lastWindowKey: string | null = null;
let repeatStreak = 0;
app.get('/api/orders', (req: Request, res: Response) => {
  requestCounter++;
  const start = Number(req.query.cursor ?? 0);
  const limit = Number(req.query.limit ?? 10);
  if (!Number.isInteger(start) || start < 0) throw new Error('invalid cursor'); // → 500 (PP006)
  const key = `${typeof req.query.cursor === 'string' ? req.query.cursor : 'none'}|${limit}`;
  if (key === lastWindowKey) repeatStreak += 1;
  else {
    lastWindowKey = key;
    repeatStreak = 0;
  }
  const offset = start + repeatStreak;
  const sorted = [...ITEMS].sort(STABLE);
  const slice = sorted.slice(offset, offset + limit);
  const nextCursor = start + limit < ITEMS.length ? start + limit : null;
  return res.json({ items: slice, nextCursor, meta: { total: ITEMS.length } });
});

// ── CORRECT keyset pagination (positive control) ─────────────────────────────
app.get('/api/items/keyset', (req: Request, res: Response) => {
  requestCounter++;
  const limit = intOr(req.query.limit, 10);
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) return res.status(400).json({ error: 'limit must be 1..1000' });
  const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : null;
  if (cursor !== null && !ITEMS.some((i) => i.id === cursor)) {
    return res.status(400).json({ error: 'unknown cursor' });
  }
  const sorted = [...ITEMS].sort(STABLE);
  const filtered = cursor ? sorted.filter((i) => i.id > cursor) : sorted;
  const slice = filtered.slice(0, limit);
  const nextCursor = slice.length === limit ? slice[slice.length - 1]!.id : null;
  return res.json({ items: slice, nextCursor, meta: { total: ITEMS.length } });
});

// ── Offset with STABLE order but NO input validation (boundary bugs only) ────
app.get('/api/legacy', (req: Request, res: Response) => {
  requestCounter++;
  const page = Number(req.query.page ?? 1);
  const limit = Number(req.query.limit ?? 10);
  if (page < 0 || Number.isNaN(page)) throw new Error('invalid page'); // → 500 (PP006)
  const sorted = [...ITEMS].sort(STABLE);
  const slice = sorted.slice((page - 1) * limit, page * limit);
  return res.json({ items: slice, meta: { total: ITEMS.length } });
});

// ── Mutation hook used by the stability suite ────────────────────────────────
app.post('/api/__test__/mutate', (_req: Request, res: Response) => {
  const probe: Item = {
    id: 'aa-mutation-probe',
    name: 'PageProof Mutation Probe',
    createdAt: '1970-01-01T00:00:00.000Z',
  };
  if (!ITEMS.some((i) => i.id === probe.id)) ITEMS.unshift(probe);
  return res.json({ inserted: probe.id });
});

app.delete('/api/__test__/mutate/aa-mutation-probe', (_req: Request, res: Response) => {
  const idx = ITEMS.findIndex((i) => i.id === 'aa-mutation-probe');
  if (idx >= 0) ITEMS.splice(idx, 1);
  return res.json({ deleted: 'aa-mutation-probe' });
});

app.use((_req: Request, res: Response) => {
  return res.status(404).json({ error: 'not found' });
});

// Express error handler → planted throws become 500s (what PP006 detects).
app.use((err: Error, _req: Request, res: Response, _next: express.NextFunction) => {
  return res.status(500).json({ error: err.message });
});

app.listen(PORT, () => {
  console.log(`pageproof fixture listening on :${PORT}`);
});
