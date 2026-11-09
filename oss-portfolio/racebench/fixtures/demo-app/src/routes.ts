/**
 * Audit-mode fixture: 4 unguarded mutating routes (RB005) + 3 guarded ones.
 * Scanned statically by `racebench audit fixtures/demo-app` — never executed.
 */

type Handler = (req: unknown, res: unknown) => void;

// ── UNGUARDED (each triggers RB005) ──────────────────────────────────────────

const app = {
  post(_route: string, _handler: Handler): void {
    /* fixture only */
  },
  put(_route: string, _handler: Handler): void {
    /* fixture only */
  },
  patch(_route: string, _handler: Handler): void {
    /* fixture only */
  },
  delete(_route: string, _handler: Handler): void {
    /* fixture only */
  },
};

app.post('/orders', (req, res) => {
  const db = { order: { create: (d: unknown) => d } };
  void req;
  void res;
  db.order.create({ items: (req as { body?: { items?: unknown } }).body?.items });
});

app.put('/profile/:id', (req, res) => {
  void res;
  const db = { user: { update: (d: unknown) => d } };
  db.user.update({
    where: { id: (req as { params?: { id?: string } }).params?.id },
    data: (req as { body?: Record<string, unknown> }).body,
  });
});

app.patch('/cart/:id', (req, res) => {
  void req;
  void res;
  const db = { cart: { update: (d: unknown) => d } };
  db.cart.update({ data: { touchedAt: new Date() } });
});

app.delete('/comments/:id', (req, res) => {
  void req;
  void res;
  const db = { comment: { delete: (d: unknown) => d } };
  db.comment.delete({ where: { id: (req as { params?: { id?: string } }).params?.id } });
});

// ── GUARDED (must NOT trigger RB005) ────────────────────────────────────────

app.put('/docs/:id', (req, res) => {
  // Optimistic concurrency via If-Match / ETag precondition.
  const ifMatch = (req as { headers?: Record<string, string> }).headers?.['if-match'];
  const currentEtag = '"v7"';
  if (ifMatch !== currentEtag) {
    (res as { status: (n: number) => { json: (b: unknown) => void } }).status(412).json({ error: 'stale' });
    return;
  }
  const db = { doc: { update: (d: unknown) => d } };
  db.doc.update({ where: { id: (req as { params?: { id?: string } }).params?.id } });
});

app.post('/users', (req, res) => {
  // Upsert → idempotent under replays.
  void res;
  const sql = "INSERT INTO users (email, name) VALUES ($1, $2) ON CONFLICT (email) DO UPDATE SET name = $2";
  void sql;
  void req;
});

app.post('/webhooks/stripe', (req, res) => {
  // Idempotency key guard.
  const key = (req as { headers?: Record<string, string> }).headers?.['idempotency-key'];
  if (!key) {
    (res as { status: (n: number) => { json: (b: unknown) => void } }).status(400).json({ error: 'missing idempotency key' });
    return;
  }
  void req;
});
