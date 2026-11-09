/** Mirrors @racebench/engine's Report contract (schemaVersion 1) for rendering only. */

export type Severity = 'error' | 'warning' | 'info';

export interface BurstRequest {
  index: number;
  status: number;
  ok: boolean;
  durationMs: number;
  offsetMs: number;
  body?: string;
}

export interface InvariantResult {
  spec: { type: string; getUrl?: string; field?: string; min?: number };
  status: 'pass' | 'fail';
  findingIds: string[];
  evidence: string[];
}

export interface Finding {
  id: string;
  severity: Severity;
  scenario?: string;
  title: string;
  detail: string;
  evidence: string[];
  fix: string;
  docsPath: string;
}

export interface ScenarioResult {
  name: string;
  description?: string;
  setup: Array<{ method: string; path: string; status: number }>;
  burst: BurstRequest[];
  invariants: InvariantResult[];
  findings: Finding[];
}

export interface AuditRoute {
  id: string;
  method: string;
  route: string;
  file: string;
  line: number;
  guarded: boolean;
  signals: string[];
}

export interface Report {
  schemaVersion: number;
  tool: string;
  version: string;
  scenarios: ScenarioResult[];
  audit?: { routesScanned: number; routes: AuditRoute[] };
  findings: Finding[];
  summary: { errors: number; warnings: number; info: number; total: number };
}
