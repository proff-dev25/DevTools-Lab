import express from "express";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import {
  buildContract,
  closeFixture,
  diffTraceFiles,
  FINDING_CATALOG,
  GOLDEN_DEMO,
  listTraces,
  loadTrace,
  recordSession,
  runCheck,
  runChaos,
  runScenarioPack,
  verdictToMarkdown,
  VERSION,
} from "../engine/index";
import type { LastVerdict } from "../engine/types";
import { renderMarkdown } from "../md";

// ── PATH RULE ────────────────────────────────────────────────────────────────
// Every filesystem path anchors to this module's URL — NEVER process.cwd() —
// so the server runs from any cwd.
const HERE = fileURLToPath(new URL(".", import.meta.url)); // .../socketproof/src/server/
const ROOT = resolve(HERE, "..", ".."); // .../socketproof/
const UI_DIR = join(ROOT, "src", "ui");
const DOCS_MD = join(ROOT, "docs", "DOCS.md");

const PORT = Number(process.env.PORT) || 3111;
const BOOT_MS = Date.now();

// ── verdict history (in-memory ring buffer, newest first) ────────────────────
// Pro feature: every engine op run through the server (record/infer/check/
// chaos/scenarios/diff) is recorded so the UI can list and revisit results.
interface HistoryEntry {
  id: number;
  at: string;
  kind: LastVerdict["kind"];
  target: string;
  summary: string;
  verdict: LastVerdict;
}
const HISTORY_LIMIT = 8;
const history: HistoryEntry[] = [];
let historySeq = 0;

function recordVerdict(v: LastVerdict): void {
  lastVerdict = v;
  history.unshift({ id: ++historySeq, at: v.at, kind: v.kind, target: v.target, summary: v.summary, verdict: v });
  if (history.length > HISTORY_LIMIT) history.pop();
}

let lastVerdict: LastVerdict | null = null;

// ── engine op serialization ──────────────────────────────────────────────────
// The fixture lifecycle (ensure/close) is process-global, so demo-mode ops must
// never overlap. Long ops are queued; reads (health/report/traces/docs) stay
// outside the queue.
let opQueue: Promise<unknown> = Promise.resolve();
function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const next = opQueue.then(fn, fn);
  opQueue = next.catch(() => undefined);
  return next;
}

// Best-effort fixture cleanup on shutdown.
for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    void closeFixture().finally(() => process.exit(0));
  });
}

function summaryFor(kind: LastVerdict["kind"], r: unknown): string {
  const rec = r as Record<string, unknown>;
  if (kind === "record") {
    const run = (rec.run ?? rec) as { frames?: number; out?: number; in?: number; info?: number; mode?: string };
    return `${run.frames ?? 0} frames (${run.out ?? 0} out / ${run.in ?? 0} in / ${run.info ?? 0} info) · mode ${run.mode ?? "live"}`;
  }
  if (kind === "infer") {
    const c = rec.contract as { events?: Record<string, unknown> } | undefined;
    return `${Object.keys(c?.events ?? {}).length} event contract(s) inferred`;
  }
  if (kind === "check" || kind === "chaos") {
    const findings = (rec.findings as Array<{ code?: string }>) ?? [];
    return `${findings.length} finding(s)${findings.length ? ` · worst ${findings[0]?.code ?? "?"}` : " · contract holds"}`;
  }
  if (kind === "scenarios") {
    return `${rec.passed ?? 0} passed · ${rec.failed ?? 0} failed scenario(s)`;
  }
  const drift = (rec.schemaDrift as unknown[]) ?? [];
  return `${rec.eventsAdded ? (rec.eventsAdded as unknown[]).length : 0} added · ${rec.eventsRemoved ? (rec.eventsRemoved as unknown[]).length : 0} removed · ${drift.length} schema drift(s)`;
}

/** Resolve a user-supplied trace input (UI dropdown value or path). */
function resolveTraceInput(input: unknown): string {
  if (typeof input !== "string" || !input.trim()) {
    throw new Error("missing \"trace\" — pass a trace name under data/traces or a trace file path");
  }
  return input.trim();
}

function normalizeTarget(body: { url?: unknown; demo?: unknown }): { url?: string; demo?: boolean } {
  if (body.url === "demo") return { demo: true };
  if (body.demo === true) return { demo: true };
  if (typeof body.url === "string" && body.url.trim()) return { url: body.url.trim() };
  return {};
}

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
        const message = err instanceof Error ? err.message : String(err);
        if (!res.headersSent) res.status(500).json({ error: message });
        else next(err);
      });
  };

app.get(
  "/api/health",
  h((_req, res) => {
    let traces = 0;
    try {
      traces = listTraces().length;
    } catch {
      traces = 0; // data/traces not created yet
    }
    res.json({
      ok: true,
      name: "socketproof",
      version: VERSION,
      uptimeSec: Math.round((Date.now() - BOOT_MS) / 1000),
      tracesStored: traces,
      lastVerdict: lastVerdict ? { kind: lastVerdict.kind, summary: lastVerdict.summary, at: lastVerdict.at } : null,
    });
  }),
);

app.get(
  "/api/report",
  h((_req, res) => {
    let traces: ReturnType<typeof listTraces> = [];
    try {
      traces = listTraces();
    } catch {
      traces = [];
    }
    res.json({
      meta: { tool: "socketproof", version: VERSION, generatedAt: new Date().toISOString() },
      traces,
      last: lastVerdict,
      catalog: FINDING_CATALOG,
      golden: GOLDEN_DEMO,
    });
  }),
);

app.post(
  "/api/record",
  h((req, res) => {
    const body = (req.body ?? {}) as { url?: unknown; demo?: unknown; seconds?: unknown };
    const target = normalizeTarget(body);
    if (!target.url && !target.demo) {
      res.status(400).json({ error: "missing target — pass {\"demo\":true} or {\"url\":\"ws://host:port\"}" });
      return;
    }
    let seconds: number | undefined;
    if (body.seconds !== undefined) {
      const n = Number(body.seconds);
      if (!Number.isInteger(n) || n < 1 || n > 120) {
        res.status(400).json({ error: "invalid seconds — use an integer between 1 and 120" });
        return;
      }
      seconds = n;
    }
    enqueue(async () => {
      try {
        const { run } = await recordSession({ url: target.url, demo: target.demo, seconds, save: true });
        recordVerdict({
          kind: "record",
          at: new Date().toISOString(),
          target: run.url,
          summary: summaryFor("record", { run }),
        });
        res.json(run);
      } finally {
        await closeFixture();
      }
    }).catch((err: unknown) => {
      if (!res.headersSent) res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    });
  }),
);

app.post(
  "/api/infer",
  h((req, res) => {
    const body = (req.body ?? {}) as { trace?: unknown };
    const traceInput = resolveTraceInput(body.trace);
    enqueue(async () => {
      const trace = loadTrace(traceInput);
      const contract = buildContract(trace);
      recordVerdict({
        kind: "infer",
        at: new Date().toISOString(),
        target: trace.meta.url,
        summary: summaryFor("infer", { contract }),
      });
      res.json({ trace: traceInput, contract });
    }).catch((err: unknown) => {
      if (!res.headersSent) res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    });
  }),
);

app.post(
  "/api/check",
  h((req, res) => {
    const body = (req.body ?? {}) as { trace?: unknown; url?: unknown; demo?: unknown; seconds?: unknown };
    const traceInput = resolveTraceInput(body.trace);
    const target = normalizeTarget(body);
    if (!target.url && !target.demo) {
      res.status(400).json({ error: "missing target — pass {\"demo\":true} or {\"url\":\"ws://host:port\"}" });
      return;
    }
    let seconds: number | undefined;
    if (body.seconds !== undefined) {
      const n = Number(body.seconds);
      if (!Number.isInteger(n) || n < 1 || n > 30) {
        res.status(400).json({ error: "invalid seconds — use an integer between 1 and 30" });
        return;
      }
      seconds = n;
    }
    enqueue(async () => {
      try {
        const result = await runCheck({ trace: traceInput, url: target.url, demo: target.demo, seconds });
        recordVerdict({
          kind: "check",
          at: new Date().toISOString(),
          target: result.url,
          summary: summaryFor("check", result),
          findings: result.findings,
          result,
        });
        res.json(result);
      } finally {
        await closeFixture();
      }
    }).catch((err: unknown) => {
      if (!res.headersSent) res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    });
  }),
);

const PROFILES = ["dupes", "disconnects", "reorder", "slow", "flood", "all"] as const;

app.post(
  "/api/chaos",
  h((req, res) => {
    const body = (req.body ?? {}) as { trace?: unknown; url?: unknown; demo?: unknown; profile?: unknown; seed?: unknown };
    const traceInput = resolveTraceInput(body.trace);
    const target = normalizeTarget(body);
    if (!target.url && !target.demo) {
      res.status(400).json({ error: "missing target — pass {\"demo\":true} or {\"url\":\"ws://host:port\"}" });
      return;
    }
    const profile = typeof body.profile === "string" && body.profile ? body.profile : "dupes";
    if (!(PROFILES as readonly string[]).includes(profile)) {
      res.status(400).json({ error: `invalid profile "${profile}" — use ${PROFILES.join("|")}` });
      return;
    }
    let seed: number | undefined;
    if (body.seed !== undefined) {
      const n = Number(body.seed);
      if (!Number.isInteger(n) || n < 0) {
        res.status(400).json({ error: "invalid seed — use a non-negative integer" });
        return;
      }
      seed = n;
    }
    enqueue(async () => {
      try {
        const result = await runChaos({ trace: traceInput, url: target.url, demo: target.demo, profile: profile as (typeof PROFILES)[number], seed });
        recordVerdict({
          kind: "chaos",
          at: new Date().toISOString(),
          target: result.url,
          summary: `${profile} · seed ${result.seed} · ${summaryFor("chaos", result)}`,
          findings: result.findings,
          result,
        });
        res.json(result);
      } finally {
        await closeFixture();
      }
    }).catch((err: unknown) => {
      if (!res.headersSent) res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    });
  }),
);

app.post(
  "/api/scenarios",
  h((req, res) => {
    const body = (req.body ?? {}) as { dir?: unknown; url?: unknown; demo?: unknown };
    const target = normalizeTarget(body);
    const dir = typeof body.dir === "string" && body.dir.trim() ? body.dir.trim() : undefined;
    enqueue(async () => {
      try {
        const result = await runScenarioPack({ dir, url: target.url, demo: target.demo });
        recordVerdict({
          kind: "scenarios",
          at: new Date().toISOString(),
          target: result.dir,
          summary: summaryFor("scenarios", result),
          findings: result.results.flatMap((r) => r.findings),
          result,
        });
        res.json(result);
      } finally {
        await closeFixture();
      }
    }).catch((err: unknown) => {
      if (!res.headersSent) res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    });
  }),
);

app.post(
  "/api/diff",
  h((req, res) => {
    const body = (req.body ?? {}) as { a?: unknown; b?: unknown };
    const a = typeof body.a === "string" ? body.a.trim() : "";
    const b = typeof body.b === "string" ? body.b.trim() : "";
    if (!a || !b) {
      res.status(400).json({ error: "missing diff inputs — pass {\"a\":\"<trace>\",\"b\":\"<trace>\"}" });
      return;
    }
    enqueue(async () => {
      const result = diffTraceFiles(a, b);
      recordVerdict({
        kind: "diff",
        at: new Date().toISOString(),
        target: `${result.a} ↔ ${result.b}`,
        summary: summaryFor("diff", result),
        result,
      });
      res.json(result);
    }).catch((err: unknown) => {
      if (!res.headersSent) res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    });
  }),
);

app.get(
  "/api/traces",
  h((_req, res) => {
    res.json({ traces: listTraces() });
  }),
);

app.get(
  "/api/traces/:name",
  h((req, res) => {
    const name = req.params.name;
    if (!name || name.includes("..") || name.includes("/") || name.includes("\\")) {
      res.status(400).json({ error: "invalid trace name" });
      return;
    }
    const trace = loadTrace(name); // throws → 500 with actionable message
    res.json(trace);
  }),
);

app.get(
  "/api/history",
  h((_req, res) => {
    res.json({
      entries: history.map((e) => ({ id: e.id, at: e.at, kind: e.kind, target: e.target, summary: e.summary, verdict: e.verdict })),
    });
  }),
);

// Report export — download the last verdict as JSON or Markdown.
app.get(
  "/api/export",
  h((req, res) => {
    if (!lastVerdict) {
      res.status(400).json({ error: "nothing to export yet — run record / check / chaos / scenarios / diff first" });
      return;
    }
    const format = req.query.format === "md" ? "md" : "json";
    if (format === "md") {
      res.set("Content-Type", "text/markdown; charset=utf-8");
      res.set("Content-Disposition", 'attachment; filename="socketproof-verdict.md"');
      res.send(verdictToMarkdown(lastVerdict));
      return;
    }
    res.set("Content-Type", "application/json; charset=utf-8");
    res.set("Content-Disposition", 'attachment; filename="socketproof-verdict.json"');
    res.send(JSON.stringify(lastVerdict, null, 2));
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
    // Template bug guard: placeholders must be replaced exactly once.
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
    hint: "try /api/health, /api/report, POST /api/record, POST /api/infer, POST /api/check, POST /api/chaos, POST /api/scenarios, POST /api/diff, /api/traces, /api/history, /api/export?format=json|md, /api/docs",
  });
});

app.listen(PORT, () => {
  console.log(`[socketproof] UI + API listening on http://localhost:${PORT}`);
});
