import { getPath } from './types.js';
import { defaultFetch } from './http.js';
import { evaluateInvariants } from './invariants/evaluate.js';
import { rb006BurstErrors, rb007NoInvariants } from './rules.js';
import { SCHEMA_VERSION, summarize, TOOL_NAME, VERSION } from './types.js';
import type {
  FetchImpl,
  Finding,
  Report,
  Scenario,
  ScenarioFile,
  ScenarioResult,
} from './types.js';

const TIMEOUT_MS = 15_000;
const MAX_BODY_CHARS = 2048;

/**
 * Burst runner: hand-rolled worker pool — fire `count` requests with `concurrency`
 * lanes as fast as possible, recording per-request status/timing/body.
 * Timings are observations for the UI timeline; they never affect findings.
 */
async function runBurst(
  fetchImpl: FetchImpl,
  baseUrl: string,
  scenario: Scenario,
): Promise<Array<{ index: number; status: number; body: string; offsetMs: number; durationMs: number }>> {
  const { burst } = scenario;
  const out: Array<{ index: number; status: number; body: string; offsetMs: number; durationMs: number }> = new Array(burst.count);
  let nextTask = 0;
  const burstStart = performance.now();

  const lane = async () => {
    for (;;) {
      const index = nextTask;
      nextTask += 1;
      if (index >= burst.count) return;
      let body: string | undefined;
      if (burst.bodyTemplate !== undefined) {
        body = burst.bodyTemplate.replace(/\{\{\s*index\s*\}\}/g, String(index));
      } else if (burst.body !== undefined) {
        body = typeof burst.body === 'string' ? burst.body : JSON.stringify(burst.body);
      }
      const url = `${baseUrl.replace(/\/+$/, '')}${burst.path}`;
      const offsetMs = performance.now() - burstStart;
      const t0 = performance.now();
      const res = await fetchImpl(url, {
        method: burst.method,
        headers: {
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(burst.headers ?? {}),
        },
        ...(body !== undefined ? { body } : {}),
      });
      const durationMs = performance.now() - t0;
      out[index] = { index, status: res.status, body: res.body.slice(0, MAX_BODY_CHARS), offsetMs, durationMs };
    }
  };

  await Promise.all(Array.from({ length: Math.min(burst.concurrency, burst.count) }, () => lane()));
  return out;
}

/**
 * Run every scenario: setup (sequential) → burst (parallel) → invariants.
 * Findings are deterministic for deterministic targets; offsets/durations are
 * observations and never affect verdicts.
 */
export async function runScenarios(
  file: ScenarioFile,
  fetchImpl: FetchImpl = defaultFetch,
  only?: string,
): Promise<Report> {
  const baseUrl = file.baseUrl;
  const results: ScenarioResult[] = [];
  const allFindings: Finding[] = [];

  const scenarios = only ? file.scenarios.filter((s) => s.name === only) : file.scenarios;
  for (const scenario of scenarios) {
    const setupResults: ScenarioResult['setup'] = [];
    for (const step of scenario.setup ?? []) {
      const body = step.body === undefined ? undefined : JSON.stringify(step.body);
      const res = await fetchImpl(`${baseUrl.replace(/\/+$/, '')}${step.path}`, {
        method: step.method ?? 'POST',
        headers: body !== undefined ? { 'content-type': 'application/json' } : {},
        ...(body !== undefined ? { body } : {}),
      });
      setupResults.push({ method: step.method ?? 'POST', path: step.path, status: res.status });
    }

    const responses = await runBurst(fetchImpl, baseUrl, scenario);
    const burstRequests = responses.map((r) => ({
      index: r.index,
      status: r.status,
      ok: r.status >= 200 && r.status < 300,
      durationMs: Math.round(r.durationMs * 10) / 10,
      offsetMs: Math.round(r.offsetMs * 10) / 10,
      body: r.body,
    }));

    const evaluation = await evaluateInvariants(
      fetchImpl,
      scenario.name,
      scenario.invariants,
      responses,
      baseUrl,
    );

    const findings: Finding[] = [...evaluation.findings];
    const non2xx = responses.filter((r) => !(r.status >= 200 && r.status < 300)).length;
    if (non2xx > 0) {
      findings.push(rb006BurstErrors(scenario.name, non2xx, histogramOf(responses.map((r) => r.status))));
    }
    if (scenario.invariants.length === 0) {
      findings.push(rb007NoInvariants(scenario.name));
    }

    results.push({
      name: scenario.name,
      description: scenario.description,
      setup: setupResults,
      burst: burstRequests,
      invariants: evaluation.results,
      findings,
    });
    allFindings.push(...findings);
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    tool: TOOL_NAME,
    version: VERSION,
    scenarios: results,
    findings: allFindings.sort((a, b) => a.id.localeCompare(b.id)),
    summary: summarize(allFindings),
  };
}

function histogramOf(statuses: number[]): string {
  const counts = new Map<number, number>();
  for (const s of statuses) counts.set(s, (counts.get(s) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => a[0] - b[0]).map(([s, n]) => `${s}×${n}`).join(', ');
}

export { getPath };
