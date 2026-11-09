/**
 * RaceBench engine — single source of truth for all contracts.
 * Findings are deterministic for deterministic targets; timings are observations only.
 */

export const VERSION = '0.1.0';
export const SCHEMA_VERSION = 1 as const;
export const TOOL_NAME = 'racebench' as const;

export type Severity = 'error' | 'warning' | 'info';

export interface SetupRequest {
  method?: string;
  path: string;
  body?: unknown;
}

export interface BurstSpec {
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: unknown;
  bodyTemplate?: string;
  count: number;
  concurrency: number;
}

export type InvariantSpec =
  | { type: 'exact-count'; getUrl: string; field: string }
  | { type: 'unique'; field: string }
  | { type: 'monotonic'; getUrl: string; field: string }
  | { type: 'floor'; getUrl: string; field: string; min: number };

export interface Scenario {
  name: string;
  description?: string;
  setup?: SetupRequest[];
  burst: BurstSpec;
  invariants: InvariantSpec[];
}

export interface ScenarioFile {
  baseUrl: string;
  scenarios: Scenario[];
}

export interface BurstRequest {
  index: number;
  status: number;
  ok: boolean;
  durationMs: number;
  offsetMs: number;
  body?: string;
}

export interface InvariantResult {
  spec: InvariantSpec;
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

export interface AuditResult {
  routesScanned: number;
  routes: AuditRoute[];
}

export interface Report {
  schemaVersion: typeof SCHEMA_VERSION;
  tool: typeof TOOL_NAME;
  version: string;
  scenarios: ScenarioResult[];
  audit?: AuditResult;
  findings: Finding[];
  summary: { errors: number; warnings: number; info: number; total: number };
}

export const SEVERITY_RANK: Record<Severity, number> = { info: 0, warning: 1, error: 2 };

export function summarize(findings: Finding[]): Report['summary'] {
  return {
    errors: findings.filter((f) => f.severity === 'error').length,
    warnings: findings.filter((f) => f.severity === 'warning').length,
    info: findings.filter((f) => f.severity === 'info').length,
    total: findings.length,
  };
}

export type FetchImpl = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{ status: number; body: string }>;

/** Tiny dot-path getter over parsed JSON. */
export function getPath(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const key of path.split('.')) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[key];
  }
  return cur;
}
