/**
 * RaceBench demo fixture — a tiny Express API with PLANTED concurrency bugs.
 * Port 3113. All state is in-memory.
 *
 * Buggy endpoints (read-modify-write / check-then-act across an await):
 *   POST /api/counter/increment  — parallel increments get lost
 *   POST /api/coupon/redeem      — limited stock can be oversold
 * Correct endpoints (atomic in a single-threaded runtime):
 *   POST /api/counter/atomic     — synchronous += 1
 *   POST /api/coupon/redeem-safe — synchronous check + decrement
 */
import express from "express";

const PORT = 3113;

interface State {
  counter: number;
  atomic: number;
  stock: number;
  safeStock: number;
}

let state: State = { counter: 0, atomic: 0, stock: 5, safeStock: 5 };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const app = express();
app.use(express.json());

app.post("/api/test/reset", (req, res) => {
  const stock = typeof req.body?.stock === "number" ? req.body.stock : 5;
  state = { counter: 0, atomic: 0, stock, safeStock: stock };
  res.json({ ok: true, state });
});

// PLANTED BUG: read-modify-write split across an await — parallel increments clobber each other.
app.post("/api/counter/increment", async (_req, res) => {
  const c = state.counter;
  await sleep(5);
  state.counter = c + 1;
  res.json({ ok: true });
});

// CORRECT: synchronous mutation, no await between read and write.
app.post("/api/counter/atomic", (_req, res) => {
  state.atomic += 1;
  res.json({ ok: true });
});

// PLANTED BUG: check-then-act across an await — stock can go negative / oversell.
app.post("/api/coupon/redeem", async (_req, res) => {
  if (state.stock <= 0) return res.status(409).json({ error: "sold out" });
  await sleep(5);
  state.stock -= 1;
  return res.json({ ok: true, remaining: state.stock });
});

// CORRECT: check + act synchronously in one tick — safe in single-threaded Node.
app.post("/api/coupon/redeem-safe", (_req, res) => {
  if (state.safeStock <= 0) return res.status(409).json({ error: "sold out" });
  state.safeStock -= 1;
  return res.json({ ok: true });
});

app.get("/api/state", (_req, res) => {
  res.json(state);
});

app.listen(PORT, "127.0.0.1", () => {
  console.log(`demo-races listening on 3113`);
});
