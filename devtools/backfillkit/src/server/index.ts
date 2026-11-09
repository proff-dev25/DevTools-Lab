import express from "express";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import {
  buildRegistry,
  compareRuns,
  createLedger,
  dryRun,
  fingerprintSource,
  getVersion,
  hasDryRunMarker,
  ledgerSummary,
  ledgerView,
  listLedgers,
  loadDef,
  loadLedger,
  markDryRun,
  planDef,
  registryToCsv,
  registryToMarkdown,
  requestCancel,
  requestPause,
  resetData,
  saveLedger,
  verifyRun,
} from "../engine/index";
import { b005NoDryRun } from "../engine/rules";
import { executeRun } from "../engine/runner";
import type { HistoryEntry, Ledger, LedgerView } from "../engine/types";
import type { RunControl } from "../engine/runner";
import { renderMarkdown } from "../md";

// ── PATH RULE ────────────────────────────────────────────────────────────────
// Every filesystem path anchors to this module's URL — NEVER process.cwd() —
// so the server runs from any cwd.
const HERE = fileURLToPath(new URL(".", import.meta.url)); // .../backfillkit/src/server/
const ROOT = resolve(HERE, "..", ".."); // .../backfillkit/
const UI_DIR = join(ROOT, "src", "ui");
const DOCS_MD = join(ROOT, "docs", "DOCS.md");

const PORT = Number(process.env.PORT) || 3110;
const BOOT_MS = Date.now();

// ── in-process runner control ────────────────────────────────────────────────
// runId → control. The server-hosted runners check this between batches;
// the ledger file on disk is still the checkpoint of record, so the CLI
// drives the very same code path (parity by construction).
interface ControlState extends RunControl {
  request(kind: "pause" | "cancel"): void;
}
const activeControls = new Map<string, ControlState>();

function makeControl(): ControlState {
  let requested: "pause" | "cancel" | null = null;
  return {
    isStopRequested: () => requested,
    request: (kind) => {
      requested = kind;
    },
  };
}

// ── history (in-memory ring buffer, newest first) ────────────────────────────
const HISTORY_LIMIT = 8;
const history: HistoryEntry[] = [];
let historySeq = 0;

function recordHistory(action: string, target: string, summary: string): void {
  history.unshift({ id: ++historySeq, at: new Date().toISOString(), action, target, summary });
  if (history.length > HISTORY_LIMIT) history.pop();
}

/** Resolve a def name-or-path from a request body/query. Throws 400-able errors. */
function resolveDefInput(input: unknown): string {
  if (typeof input !== "string" || input.trim() === "") {
    throw new BadRequest(`missing "def" — pass a def name (e.g. "normalize-emails") or a *.backfill.json path`);
  }
  return input.trim();
}

class BadRequest extends Error {}
class NotFound extends Error {}
class Conflict extends Error {}

function fail(status: number, err: unknown, res: express.Response): void {
  const message = err instanceof Error ? err.message : String(err);
  res.status(status).json({ error: message });
}

// Boot: load the run registry from disk (runs persist in data/backfills/) —
// nothing else is auto-loaded, nothing is executed.
const bootRuns = listLedgers();

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "256kb" }));
app.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

const h =
  (fn: express.RequestHandler): express.RequestHandler =>
  (req, res, next) => {
    // Promise.resolve().then(...) also catches synchronous throws from fn.
    Promise.resolve()
      .then(() => fn(req, res, next))
      .catch((err: unknown) => {
        if (err instanceof BadRequest) {
          if (!res.headersSent) res.status(400).json({ error: err.message });
          return;
        }
        if (err instanceof NotFound) {
          if (!res.headersSent) res.status(404).json({ error: err.message });
          return;
        }
        if (err instanceof Conflict) {
          if (!res.headersSent) res.status(409).json({ error: err.message });
          return;
        }
        const message = err instanceof Error ? err.message : String(err);
        if (!res.headersSent) res.status(500).json({ error: message });
        else next(err);
      });
  };

app.get(
  "/api/health",
  h((_req, res) => {
    const runs = listLedgers();
    res.json({
      ok: true,
      name: "backfillkit",
      version: getVersion(),
      uptimeSec: Math.round((Date.now() - BOOT_MS) / 1000),
      activeRuns: runs.filter((r) => r.status === "running").length,
      completedRuns: runs.filter((r) => r.status === "completed").length,
      hostedRuns: activeControls.size,
      bootRuns: bootRuns.length,
    });
  }),
);

app.get(
  "/api/report",
  h((_req, res) => {
    res.json(buildRegistry());
  }),
);

app.get(
  "/api/plan",
  h((req, res) => {
    const defInput = resolveDefInput(req.query.def);
    const { def } = loadDef(defInput);
    const plan = planDef(def.name);
    recordHistory("plan", plan.defName, `${plan.sourceRows} rows · ${plan.totalBatches} batches · ${plan.warnings.length} warning(s)`);
    res.json(plan);
  }),
);

app.post(
  "/api/dry-run",
  h((req, res) => {
    const body = (req.body ?? {}) as { def?: unknown; samples?: unknown };
    const defInput = resolveDefInput(body.def);
    const { def } = loadDef(defInput);
    let samples = 20;
    if (body.samples !== undefined) {
      const n = Number(body.samples);
      if (!Number.isInteger(n) || n < 1 || n > 10000) throw new BadRequest(`invalid "samples" — use an integer between 1 and 10000`);
      samples = n;
    }
    const result = dryRun(def.name, { samples });
    markDryRun(def.name, samples); // the B005 marker — dry-run before run
    recordHistory(
      "dry-run",
      def.name,
      `${result.batchesSampled}/${result.batchesTotal} batches · ${result.changedRows} changed rows · ${result.findings.length} finding(s)`,
    );
    res.json(result);
  }),
);

app.post(
  "/api/run",
  h((req, res) => {
    const body = (req.body ?? {}) as { def?: unknown; iAmSure?: unknown; stopAfterBatches?: unknown; keepGoing?: unknown };
    const defInput = resolveDefInput(body.def);
    const { def, relPath } = loadDef(defInput);
    if (body.iAmSure !== true) {
      throw new BadRequest(`refusing to run a backfill without iAmSure:true (it writes data — that is the whole point)`);
    }
    if (!hasDryRunMarker(def.name)) {
      const finding = b005NoDryRun(def.name, `data/out/${def.name}/.dryrun-done`);
      res.status(400).json({ error: "run refused — dry-run first (B005)", findings: [finding] });
      return;
    }
    let stopAfterBatches: number | undefined;
    if (body.stopAfterBatches !== undefined) {
      const n = Number(body.stopAfterBatches);
      if (!Number.isInteger(n) || n < 1) throw new BadRequest(`invalid "stopAfterBatches" — use a positive integer`);
      stopAfterBatches = n;
    }
    const running = listLedgers().find((l) => l.defName === def.name && l.status === "running");
    if (running) {
      throw new Conflict(
        `a run for "${def.name}" is already running (${running.runId}) — pause or cancel it before starting another (a dead runner's ledger: cancel with force)`,
      );
    }
    // Pre-create the ledger synchronously so the 202 response carries the real runId;
    // executeRun then reuses it (newRunId) — one code path for CLI and server.
    const control = makeControl();
    const pre = createLedger(
      def,
      relPath,
      fingerprintSource(def.source),
      { stopAfterBatches, keepGoing: body.keepGoing === true },
    );
    saveLedger(pre);
    activeControls.set(pre.runId, control);
    void executeRun({
      defInput: def.name,
      newRunId: pre.runId,
      stopAfterBatches,
      keepGoing: body.keepGoing === true,
      control,
    })
      .then((ledger) => {
        activeControls.delete(ledger.runId);
        recordHistory("run-finished", ledger.defName, `${ledger.runId} → ${ledger.status} · ${ledger.stats.rowsDone}/${ledger.sourceRows} rows`);
      })
      .catch((err: unknown) => {
        activeControls.delete(pre.runId);
        console.error("[backfillkit] run crashed:", err);
        recordHistory("run-crashed", def.name, err instanceof Error ? err.message : String(err));
      });
    recordHistory("run", def.name, `${pre.runId} · ${pre.totalBatches === 1 ? "batches pending" : pre.totalBatches} · throttle ${pre.throttleRowsPerSec}/s`);
    res.status(202).json(ledgerView(loadLedger(pre.runId)));
  }),
);

app.get(
  "/api/runs",
  h((_req, res) => {
    res.json({ runs: listLedgers().map(ledgerSummary) });
  }),
);

app.get(
  "/api/runs/:id",
  h((req, res) => {
    const ledger = loadLedgerOr404(req.params.id);
    res.json(ledgerView(ledger));
  }),
);

function loadLedgerOr404(runId: string): Ledger {
  if (typeof runId !== "string" || runId.trim() === "" || runId.includes("/") || runId.includes("..")) {
    throw new BadRequest("invalid runId");
  }
  try {
    return loadLedger(runId);
  } catch {
    throw new NotFound(`no such backfill run: ${runId} (see GET /api/runs)`);
  }
}

app.post(
  "/api/runs/:id/pause",
  h((req, res) => {
    const ledger = loadLedgerOr404(req.params.id);
    try {
      const hosted = activeControls.get(ledger.runId);
      if (hosted) {
        hosted.request("pause");
        requestPause(ledger.runId); // disk flag too — same signal the CLI uses
      } else {
        // not server-hosted: a CLI-driven run gets the flag; a stale "running"
        // ledger with no live runner is paused directly (the flag would sit forever)
        requestPause(ledger.runId, ledger.status === "running" && !ledgerRecentlyActive(ledger));
      }
    } catch (err) {
      throw new BadRequest(err instanceof Error ? err.message : String(err));
    }
    const updated = loadLedger(ledger.runId);
    recordHistory("pause", updated.defName, `${updated.runId} · ${updated.doneBatchIds.length}/${updated.totalBatches} batches`);
    res.json(ledgerView(updated));
  }),
);

/** A "running" ledger whose updatedAt is older than 30s has no live runner. */
function ledgerRecentlyActive(ledger: Ledger): boolean {
  const ageMs = Date.now() - (Date.parse(ledger.stats.updatedAt) || 0);
  return ageMs < 30_000;
}

app.post(
  "/api/runs/:id/resume",
  h((req, res) => {
    const ledger = loadLedgerOr404(req.params.id);
    if (activeControls.has(ledger.runId)) throw new Conflict(`run ${ledger.runId} is already active on this server`);
    if (ledger.status === "running") throw new Conflict(`run ${ledger.runId} is marked running — pause/cancel it first`);
    if (ledger.status === "completed") throw new BadRequest(`run ${ledger.runId} is already completed — nothing to resume`);
    const body = (req.body ?? {}) as { retryFailed?: unknown };
    const control = makeControl();
    activeControls.set(ledger.runId, control);
    void executeRun({
      defInput: ledger.defPath,
      resumeRunId: ledger.runId,
      retryFailed: body.retryFailed === true,
      control,
    })
      .then((final) => {
        activeControls.delete(final.runId);
        recordHistory("resume-finished", final.defName, `${final.runId} → ${final.status} · ${final.stats.rowsDone}/${final.sourceRows} rows`);
      })
      .catch((err: unknown) => {
        activeControls.delete(ledger.runId);
        console.error("[backfillkit] resume crashed:", err);
        recordHistory("resume-crashed", ledger.defName, err instanceof Error ? err.message : String(err));
      });
    recordHistory("resume", ledger.defName, `${ledger.runId} · resuming from ${ledger.doneBatchIds.length}/${ledger.totalBatches} batches`);
    res.status(202).json(ledgerView(loadLedger(ledger.runId)));
  }),
);

app.post(
  "/api/runs/:id/cancel",
  h((req, res) => {
    const ledger = loadLedgerOr404(req.params.id);
    const body = (req.body ?? {}) as { force?: unknown };
    try {
      const hosted = activeControls.get(ledger.runId);
      if (hosted) {
        hosted.request("cancel");
        requestCancel(ledger.runId); // disk flag too
      } else if (ledger.status === "running") {
        // running but NOT hosted here → a CLI run (leave the flag for it) or a dead
        // ledger; with no live server runner a flag would sit forever, so stale
        // ledgers are cancelled directly.
        requestCancel(ledger.runId, !ledgerRecentlyActive(ledger));
      } else {
        requestCancel(ledger.runId, body.force === true);
      }
    } catch (err) {
      throw new BadRequest(err instanceof Error ? err.message : String(err));
    }
    const updated = loadLedger(ledger.runId);
    recordHistory("cancel", updated.defName, `${updated.runId} → ${updated.status}`);
    res.json(ledgerView(updated));
  }),
);

app.post(
  "/api/verify",
  h((req, res) => {
    const body = (req.body ?? {}) as { runId?: unknown };
    if (typeof body.runId !== "string" || body.runId.trim() === "") throw new BadRequest(`missing "runId"`);
    const report = verifyRun(body.runId.trim());
    recordHistory(
      "verify",
      report.meta.defName,
      `${report.meta.runId} → ${report.ok ? "PASSED" : "FAILED"} · ${report.invariants.filter((i) => i.ok).length}/${report.invariants.length} invariants`,
    );
    res.json(report);
  }),
);

app.get(
  "/api/compare",
  h((req, res) => {
    const a = typeof req.query.a === "string" ? req.query.a.trim() : "";
    const b = typeof req.query.b === "string" ? req.query.b.trim() : "";
    if (a === "" || b === "") {
      throw new BadRequest(`missing compare inputs — pass ?a=<runId>&b=<runId>`);
    }
    try {
      // read-only analysis — no history, no writes; loadLedger throws on
      // unknown ids and that maps to an actionable 400 below.
      res.json(compareRuns(a, b, getVersion()));
    } catch (err) {
      throw new BadRequest(err instanceof Error ? err.message : String(err));
    }
  }),
);

app.post(
  "/api/reset",
  h((_req, res) => {
    // stop any in-process runners first (they would recreate data/ mid-wipe)
    for (const control of activeControls.values()) control.request("cancel");
    const removed = resetData();
    activeControls.clear();
    history.length = 0;
    recordHistory("reset", "data/", `${removed.runs} run(s) + ${removed.outDirs} output dir(s) wiped — fixtures untouched`);
    res.json({ ok: true, removed });
  }),
);

app.get(
  "/api/history",
  h((_req, res) => {
    res.json({ entries: history });
  }),
);

app.get(
  "/api/export",
  h((req, res) => {
    const reg = buildRegistry();
    const format = req.query.format === "md" ? "md" : req.query.format === "csv" ? "csv" : "json";
    if (format === "md") {
      res.set("Content-Type", "text/markdown; charset=utf-8");
      res.set("Content-Disposition", 'attachment; filename="backfillkit-report.md"');
      res.send(registryToMarkdown(reg));
      return;
    }
    if (format === "csv") {
      res.set("Content-Type", "text/csv; charset=utf-8");
      res.set("Content-Disposition", 'attachment; filename="backfillkit-runs.csv"');
      res.send(registryToCsv(reg));
      return;
    }
    res.set("Content-Type", "application/json; charset=utf-8");
    res.set("Content-Disposition", 'attachment; filename="backfillkit-report.json"');
    res.send(JSON.stringify(reg, null, 2));
  }),
);

app.get(
  "/api/docs",
  h((_req, res) => {
    const markdown = readFileSync(DOCS_MD, "utf8");
    res.json({ markdown, html: renderMarkdown(markdown) });
  }),
);

function sendIndex(res: express.Response): void {
  let html = readFileSync(join(UI_DIR, "index.html"), "utf8");
  html = html.split("__XT_PORT__").join(String(PORT));
  if (html.includes("__XT_PORT__")) {
    // Template bug guard: the placeholder must be replaced everywhere.
    res.status(500).json({ error: "UI template still contains __XT_PORT__ after replacement — template bug" });
    return;
  }
  res.type("html").send(html);
}

app.get("/", h((_req, res) => sendIndex(res)));
app.get("/index.html", h((_req, res) => sendIndex(res)));

app.use(express.static(UI_DIR));

app.use("/api", (_req, res) => {
  res.status(404).json({
    error: "not found",
    hint: "try /api/health, /api/report, /api/plan?def=…, POST /api/dry-run, POST /api/run, /api/runs, /api/runs/:id, POST /api/runs/:id/pause|resume|cancel, POST /api/verify, /api/compare?a=<runId>&b=<runId>, POST /api/reset, /api/history, /api/export?format=json|md|csv, /api/docs",
  });
});

app.listen(PORT, () => {
  console.log(`[backfillkit] UI + API listening on http://localhost:${PORT} · ${bootRuns.length} persisted run(s) loaded`);
});
