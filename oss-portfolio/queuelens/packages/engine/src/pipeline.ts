import { resolve } from 'node:path';
import { scanTopology } from './scanner/topology.js';
import { applyRules } from './rules.js';
import { SCHEMA_VERSION, summarize, VERSION } from './types.js';
import type { Report } from './types.js';

/**
 * Full pipeline: topology scan → rule pack → report.
 * Pure & deterministic: same dir → same Report.
 */
export function scanQueueLens(rootDir: string): Report {
  const dir = resolve(rootDir);
  const graph = scanTopology(dir);
  const findings = applyRules(graph);
  return {
    schemaVersion: SCHEMA_VERSION,
    tool: 'queuelens',
    version: VERSION,
    rootDir: dir,
    filesScanned: new Set(graph.nodes.map((n) => n.file).concat(graph.workers.map((w) => w.file), graph.producers.map((p) => p.file))).size,
    graph,
    findings,
    summary: summarize(findings),
  };
}
