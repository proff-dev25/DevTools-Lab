import { completenessFindings, completenessInvariant, walkCursor, walkOffset } from './suites/completeness.js';
import { stabilitySuite } from './suites/stability.js';
import { cursorSoundnessSuite } from './suites/cursorSoundness.js';
import { tieBreakSuite } from './suites/tieBreak.js';
import { boundarySuite } from './suites/boundary.js';
import { defaultFetch } from './http.js';
import { SCHEMA_VERSION, summarize, TOOL_NAME, VERSION } from './types.js';
import type { FetchImpl, Finding, Report, TargetConfig, TargetResult } from './types.js';

/**
 * Probe orchestrator: runs every applicable invariant suite per target.
 * Deterministic: identical server behavior → identical findings.
 */
export async function runProbe(
  targets: TargetConfig[],
  fetchImpl: FetchImpl = defaultFetch,
): Promise<Report> {
  const results: TargetResult[] = [];

  for (const target of targets) {
    const requests: TargetResult['requests'] = [];
    const walks: TargetResult['walks'] = [];
    const invariants: TargetResult['invariants'] = [];
    const findings: Finding[] = [];

    // 1. Completeness (the canonical walk).
    const mainWalk =
      target.strategy === 'offset'
        ? await walkOffset(fetchImpl, target, target.limit, `completeness walk (limit=${target.limit})`, requests)
        : await walkCursor(fetchImpl, target, target.limit, `completeness walk (limit=${target.limit})`, requests);
    walks.push(mainWalk);
    const cFindings = completenessFindings(mainWalk, target.name);
    findings.push(...cFindings);
    invariants.push(completenessInvariant(cFindings));

    // 2. Stability under mutation (needs a mutation hook).
    const stability = await stabilitySuite(fetchImpl, target, requests);
    walks.push(...stability.walks);
    findings.push(...stability.findings);
    invariants.push(stability.result);

    // 3. Cursor soundness (cursor mode only).
    const soundness = await cursorSoundnessSuite(fetchImpl, target, requests);
    findings.push(...soundness.findings);
    invariants.push(soundness.result);

    // 4. Tie-break audit.
    const tieBreak = await tieBreakSuite(fetchImpl, target, requests);
    findings.push(...tieBreak.findings);
    invariants.push(tieBreak.result);

    // 5. Boundary probes.
    const boundary = await boundarySuite(fetchImpl, target, requests);
    findings.push(...boundary.findings);

    results.push({
      name: target.name,
      strategy: target.strategy,
      baseUrl: target.baseUrl,
      path: target.path,
      requests,
      walks,
      invariants,
      probes: boundary.rows,
      findings,
    });
  }

  const findings = results.flatMap((r) => r.findings).sort((a, b) => a.id.localeCompare(b.id));
  return {
    schemaVersion: SCHEMA_VERSION,
    tool: TOOL_NAME,
    version: VERSION,
    targets: results,
    findings,
    summary: summarize(findings),
  };
}
