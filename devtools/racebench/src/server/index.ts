/**
 * RaceBench web server — Express on port 3104 (override with PORT).
 * Manages the bundled demo fixture (port 3113) as a child process, runs the
 * suite on boot and serves the vanilla-JS UI plus a JSON API.
 */
import express, { type Request, type Response } from "express";
import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderMarkdown } from "../md";
import {
  VERSION,
  FIXTURE_PORT,
  bundledSuitePath,
  describeInvariant,
  docsPath,
  ensureFixture,
  isEndpointUp,
  loadSuite,
  runSuite,
  sleep,
  type RunReport,
} from "../engine/index";

const PORT = Number(process.env.PORT) || 3104;
const FIXTURE_URL = `http://127.0.0.1:${FIXTURE_PORT}`;

const uiDir = fileURLToPath(new URL("../ui", import.meta.url));
const indexHtmlPath = fileURLToPath(new URL("../ui/index.html", import.meta.url));

let fixtureChild: ChildProcess | null = null;
let lastReport: RunReport | null = null;
let runBusy = false;
const bootedAt = Date.now();

const app = express();
app.use(express.json());
app.use((_req, res, next) => {
  res.set("cache-control", "no-store");
  next();
});

async function fixtureUp(): Promise<boolean> {
  return isEndpointUp(FIXTURE_URL, 500);
}

async function startFixture(): Promise<void> {
  const handle = await ensureFixture(FIXTURE_URL);
  if (handle.spawned) fixtureChild = handle.child;
}

function stopFixture(): void {
  if (fixtureChild) {
    try {
      fixtureChild.kill("SIGTERM");
    } catch {
      /* already gone */
    }
    fixtureChild = null;
  }
}

app.get("/api/health", async (_req: Request, res: Response) => {
  res.json({
    ok: true,
    name: "racebench",
    version: VERSION,
    uptimeSec: Math.round((Date.now() - bootedAt) / 1000),
    fixtureRunning: await fixtureUp(),
  });
});

app.get("/api/scenarios", (_req: Request, res: Response) => {
  const suite = loadSuite(bundledSuitePath());
  res.json({
    name: suite.name,
    baseUrl: suite.baseUrl,
    scenarios: suite.scenarios.map((s) => ({
      name: s.name,
      fire: { count: s.fire.count, method: s.fire.request.method, path: s.fire.request.path },
      fireSpec: `${s.fire.request.method} ${s.fire.request.path} × ${s.fire.count} parallel`,
      invariant: s.invariant,
      invariantLine: describeInvariant(s),
    })),
  });
});

app.post("/api/run", async (req: Request, res: Response) => {
  if (runBusy) {
    res.status(409).json({ error: "a run is already in progress" });
    return;
  }
  runBusy = true;
  try {
    await startFixture();
    const suite = loadSuite(bundledSuitePath());
    const subset = Array.isArray(req.body?.scenarios)
      ? req.body.scenarios.filter((s: unknown) => typeof s === "string" && s.length > 0)
      : undefined;
    lastReport = await runSuite(suite.baseUrl, suite.scenarios, subset);
    res.json(lastReport);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  } finally {
    runBusy = false;
  }
});

app.get("/api/report", (_req: Request, res: Response) => {
  res.json(lastReport);
});

app.get("/api/fixture/status", async (_req: Request, res: Response) => {
  res.json({ running: await fixtureUp(), pid: fixtureChild?.pid ?? null, port: FIXTURE_PORT });
});

app.post("/api/fixture/start", async (_req: Request, res: Response) => {
  try {
    await startFixture();
    res.json({ ok: true, running: await fixtureUp(), pid: fixtureChild?.pid ?? null });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
});

app.post("/api/fixture/stop", async (_req: Request, res: Response) => {
  stopFixture();
  // Wait until the port actually frees (SIGTERM teardown can take a moment),
  // so the response reflects reality rather than a dying socket.
  const deadline = Date.now() + 2000;
  let running = await fixtureUp();
  while (running && Date.now() < deadline) {
    await sleep(100);
    running = await fixtureUp();
  }
  res.json({ ok: true, running });
});

app.get("/api/docs", (_req: Request, res: Response) => {
  const markdown = readFileSync(docsPath(), "utf8");
  res.json({ markdown, html: renderMarkdown(markdown) });
});

app.get("/", (_req: Request, res: Response) => {
  const html = readFileSync(indexHtmlPath, "utf8").replaceAll("__XT_PORT__", String(PORT));
  res.type("html").send(html);
});

app.use(express.static(uiDir));

async function boot(): Promise<void> {
  try {
    await startFixture();
    console.log(`fixture ready on ${FIXTURE_PORT}`);
  } catch (err) {
    console.warn(`fixture boot failed (non-fatal): ${err instanceof Error ? err.message : String(err)}`);
  }
  try {
    const suite = loadSuite(bundledSuitePath());
    lastReport = await runSuite(suite.baseUrl, suite.scenarios);
    console.log(`initial suite run complete: ${lastReport.stats.pass} pass · ${lastReport.stats.fail} fail`);
  } catch (err) {
    console.warn(`initial run failed (non-fatal): ${err instanceof Error ? err.message : String(err)}`);
  }
}

app.listen(PORT, () => {
  console.log(`racebench listening on ${PORT}`);
  void boot();
});

function shutdown(): void {
  stopFixture();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.on("exit", () => {
  if (fixtureChild) {
    try {
      fixtureChild.kill("SIGTERM");
    } catch {
      /* already gone */
    }
  }
});
