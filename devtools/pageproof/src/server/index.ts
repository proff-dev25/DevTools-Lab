/**
 * PageProof web server — the UI-facing half of CLI ⇄ UI parity.
 *
 * Boot sequence: start the bundled demo fixture (on demand) → kick off a full
 * demo run in the background → serve the SPA + JSON API on PORT (default 3102).
 */
import express from "express";
import { readFileSync } from "node:fs";
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runTarget, registry, VERSION, type RunReport, type TargetConfig } from "../engine/index.js";
import { mdToHtml } from "../md.js";

const PORT = Number(process.env.PORT) || 3102;
const FIXTURE_PORT = 3112;
const FIXTURE_BASE_URL = `http://127.0.0.1:${FIXTURE_PORT}`;

const FIXTURE_PATH = fileURLToPath(new URL("../../fixtures/demo-api/server.ts", import.meta.url));
const DEMO_CONFIG_PATH = fileURLToPath(new URL("../../fixtures/demo-api/pageproof.config.json", import.meta.url));
const DOCS_PATH = fileURLToPath(new URL("../../docs/DOCS.md", import.meta.url));
const UI_DIR = path.dirname(fileURLToPath(new URL("../ui/index.html", import.meta.url)));

const demoConfig = JSON.parse(readFileSync(DEMO_CONFIG_PATH, "utf8")) as TargetConfig;

let fixtureChild: ChildProcess | null = null;
let lastReport: RunReport | null = null;
let bootError: string | null = null;

// ------------------------------------------------------------- fixture ----
async function fixtureUp(timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${FIXTURE_BASE_URL}/api/state`, { signal: AbortSignal.timeout(400) });
      if (res.ok) return true;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

async function startFixture(): Promise<boolean> {
  if (await fixtureUp(400)) return true; // already running (ours or external)
  if (!fixtureChild) {
    fixtureChild = spawn(process.execPath, [FIXTURE_PATH], {
      stdio: ["ignore", "ignore", "pipe"], // bun/node runs the TS fixture directly
      env: { ...process.env, PORT: String(FIXTURE_PORT) }, // never inherit our own port
    });
    fixtureChild.stderr?.on("data", (d: Buffer) => process.stderr.write(`[fixture] ${d}`));
    fixtureChild.on("exit", () => {
      fixtureChild = null;
    });
  }
  return fixtureUp(5000);
}

async function stopFixture(): Promise<boolean> {
  if (!fixtureChild) return false; // nothing we own to stop
  const child = fixtureChild;
  child.kill("SIGTERM");
  fixtureChild = null;
  await new Promise((r) => setTimeout(r, 200));
  return true;
}

// ----------------------------------------------------------------- app ----
const app = express();
app.use(express.json());
app.set("etag", false);
app.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

/** Serialize runs so concurrent /api/run calls never interleave fixture resets. */
let runChain: Promise<unknown> = Promise.resolve();

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    name: "pageproof",
    version: VERSION,
    uptimeSec: Math.round(process.uptime()),
    fixtureRunning: fixtureChild !== null,
  });
});

app.get("/api/configs", (_req, res) => {
  res.json({
    configs: [
      {
        name: demoConfig.name,
        source: "bundled",
        baseUrl: demoConfig.baseUrl,
        endpoints: demoConfig.endpoints,
        writers: demoConfig.writers,
      },
    ],
    invariants: registry.map((i) => ({ name: i.name, description: i.description })),
  });
});

app.post("/api/run", (req, res) => {
  const body = (req.body ?? {}) as { invariants?: string[]; endpoints?: string[] };
  runChain = runChain
    .then(async () => {
      const report = await runTarget(demoConfig, {
        invariants: Array.isArray(body.invariants) ? body.invariants : undefined,
        endpoints: Array.isArray(body.endpoints) ? body.endpoints : undefined,
      });
      lastReport = report;
      res.json(report);
    })
    .catch((err: Error) => {
      res.status(500).json({ error: err.message });
    });
});

app.get("/api/report", (_req, res) => {
  if (!lastReport) {
    res.status(404).json({ error: bootError ? `boot run failed: ${bootError}` : "no report yet — boot run in progress" });
    return;
  }
  res.json(lastReport);
});

app.get("/api/fixture/status", (_req, res) => {
  res.json({ running: fixtureChild !== null, pid: fixtureChild?.pid ?? null, port: FIXTURE_PORT });
});

app.post("/api/fixture/start", async (_req, res) => {
  const ok = await startFixture();
  res.json({ started: ok, running: fixtureChild !== null, pid: fixtureChild?.pid ?? null, port: FIXTURE_PORT });
});

app.post("/api/fixture/stop", async (_req, res) => {
  const stopped = await stopFixture();
  res.json({ stopped, running: fixtureChild !== null, pid: fixtureChild?.pid ?? null, port: FIXTURE_PORT });
});

app.get("/api/docs", (_req, res) => {
  try {
    const markdown = readFileSync(DOCS_PATH, "utf8");
    res.json({ markdown, html: mdToHtml(markdown) });
  } catch (err) {
    res.status(500).json({ error: `docs unavailable: ${(err as Error).message}` });
  }
});

// ------------------------------------------------------------- UI ----
app.get("/", (_req, res) => {
  try {
    const html = readFileSync(path.join(UI_DIR, "index.html"), "utf8").replaceAll("__XT_PORT__", String(PORT));
    res.type("html").send(html);
  } catch (err) {
    res.status(500).type("text").send(`UI unavailable: ${(err as Error).message}`);
  }
});
app.use(express.static(UI_DIR, { etag: false, setHeaders: (res) => res.set("Cache-Control", "no-store") }));

// ------------------------------------------------------------- boot ----
const server = app.listen(PORT, () => {
  console.log(`pageproof listening on http://127.0.0.1:${PORT}`);
});

void (async () => {
  try {
    const ok = await startFixture();
    if (!ok) throw new Error("demo fixture did not become ready within 5s");
    const report = await runTarget(demoConfig);
    lastReport = report;
    console.log(`boot demo run complete: ${report.stats.pass} pass · ${report.stats.fail} fail · ${report.stats.warn} warn`);
  } catch (err) {
    bootError = (err as Error).message;
    console.error(`boot demo run failed (non-fatal): ${bootError}`);
  }
})();

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    server.close();
    if (fixtureChild) fixtureChild.kill("SIGTERM");
    process.exit(0);
  });
}
