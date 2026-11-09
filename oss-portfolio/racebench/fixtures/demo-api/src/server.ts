/**
 * RaceBench fixture API — deliberately planted race conditions.
 * Every planted bug is caught by a specific invariant (see README.md).
 *
 * The capture-before-await pattern makes failures deterministic: every request in
 * a burst reads the same stale value, then writes, so the final state always
 * disagrees with the number of 2xx responses.
 *
 * Run: bun src/server.ts --port 3102
 */
import express, { type Request, type Response } from 'express';

const args = process.argv.slice(2);
const portFlag = args.indexOf('--port');
const PORT = portFlag >= 0 ? Number(args[portFlag + 1]) : 3102;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface State {
  coupons: Map<string, { redeemedCount: number }>;
  nextReceipt: number;
  account: { balance: number };
  events: Array<{ seq: number }>;
  nextSeq: number;
}

const state: State = {
  coupons: new Map(),
  nextReceipt: 1,
  account: { balance: 50 },
  events: [],
  nextSeq: 1,
};

function reset(): void {
  state.coupons = new Map([['SAVE20', { redeemedCount: 0 }]]);
  state.nextReceipt = 1;
  state.account = { balance: 50 };
  state.events = [];
  state.nextSeq = 1;
}

const app = express();
app.use(express.json());

// ── setup ────────────────────────────────────────────────────────────────────
app.post('/api/reset', (_req: Request, res: Response) => {
  reset();
  return res.json({ ok: true });
});

app.get('/api/health', (_req: Request, res: Response) => {
  return res.json({ ok: true });
});

// ── RB001: lost update on coupon redemption ─────────────────────────────────
app.post('/api/coupon/redeem', async (req: Request, res: Response) => {
  const code = typeof req.body?.code === 'string' ? req.body.code : '';
  const coupon = state.coupons.get(code);
  if (!coupon) return res.status(404).json({ error: 'unknown coupon' });
  const current = coupon.redeemedCount; // ← captured BEFORE the await
  await sleep(30);
  coupon.redeemedCount = current + 1; // ← every parallel request writes the same value
  return res.json({ ok: true, redeemedCount: coupon.redeemedCount });
});

// Positive control: atomic increment.
app.post('/api/coupon/redeem-atomic', (req: Request, res: Response) => {
  const code = typeof req.body?.code === 'string' ? req.body.code : '';
  const coupon = state.coupons.get(code);
  if (!coupon) return res.status(404).json({ error: 'unknown coupon' });
  coupon.redeemedCount += 1; // synchronous → atomic in the event loop
  return res.json({ ok: true, redeemedCount: coupon.redeemedCount });
});

app.get('/api/coupons/:code', (req: Request, res: Response) => {
  const coupon = state.coupons.get(req.params.code ?? '');
  if (!coupon) return res.status(404).json({ error: 'unknown coupon' });
  return res.json({ code: req.params.code, redeemedCount: coupon.redeemedCount });
});

// ── RB002: duplicate receipts via captured counter ──────────────────────────
app.post('/api/receipts', async (req: Request, res: Response) => {
  const current = state.nextReceipt; // ← captured before the await
  await sleep(20);
  const receiptId = `rc-${current}`; // ← every parallel request returns the same id
  state.nextReceipt = current + 1;
  return res.json({ ok: true, receiptId });
});

// Positive control: synchronous, unique.
app.post('/api/receipts-safe', (_req: Request, res: Response) => {
  const receiptId = `rc-${state.nextReceipt++}`;
  return res.json({ ok: true, receiptId });
});

// ── RB003: stale check-then-act overdraft ───────────────────────────────────
app.post('/api/transfer', async (req: Request, res: Response) => {
  const amount = Number(req.body?.amount ?? 1);
  const balanceAtCheck = state.account.balance; // ← captured before the await
  await sleep(25);
  if (balanceAtCheck >= amount) {
    // The guard used a STALE balance; the decrement hits the CURRENT one.
    state.account.balance = state.account.balance - amount;
    return res.json({ ok: true, balance: state.account.balance });
  }
  return res.status(409).json({ error: 'insufficient funds' });
});

app.get('/api/account', (_req: Request, res: Response) => {
  return res.json({ balance: state.account.balance });
});

// ── RB004: duplicate sequence numbers ───────────────────────────────────────
app.post('/api/enqueue', async (_req: Request, res: Response) => {
  const s = state.nextSeq; // ← captured before the await
  await sleep(15);
  state.events.push({ seq: s });
  state.nextSeq = s + 1;
  return res.json({ ok: true, seq: s });
});

app.get('/api/events', (_req: Request, res: Response) => {
  return res.json({ events: state.events });
});

app.use((_req: Request, res: Response) => {
  return res.status(404).json({ error: 'not found' });
});

app.listen(PORT, () => {
  console.log(`racebench fixture listening on :${PORT}`);
});
