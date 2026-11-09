/**
 * PageProof engine — single source of truth for all contracts.
 * Pure & deterministic: findings depend only on server responses, never on wall clocks.
 */

export const VERSION = '0.1.0';
export const SCHEMA_VERSION = 1 as const;
export const TOOL_NAME = 'pageproof' as const;

export type Severity = 'error' | 'warning' | 'info';
export type Strategy = 'offset' | 'cursor';

export interface TargetConfig {
  name: string;
  baseUrl: string;
  path: string;
  strategy: Strategy;
  pageParam: string;
  limitParam: string;
  cursorParam: string;
  limit: number;
  maxPages: number;
  itemsPath: string;
  totalPath?: string;
  nextCursorPath: string;
  idPath: string;
  mutation?: {
    mutateUrl: string;
    mutateMethod: string;
    deleteUrl?: string;
    deleteMethod?: string;
  };
}

export const DEFAULT_TARGET: Omit<TargetConfig, 'name' | 'baseUrl' | 'path' | 'strategy'> = {
  pageParam: 'page',
  limitParam: 'limit',
  cursorParam: 'cursor',
  limit: 10,
  maxPages: 25,
  itemsPath: 'items',
  nextCursorPath: 'nextCursor',
  idPath: 'id',
};

export interface ProbeRequest {
  url: string;
  method: string;
  status: number;
  ok: boolean;
  durationMs: number;
}

export interface WalkItem {
  page: number;
  index: number;
  itemId: string;
}

export interface WalkResult {
  label: string;
  pages: ProbeRequest[];
  items: WalkItem[];
  duplicateIds: string[];
  unionCount: number;
  total?: number;
}

export interface InvariantResult {
  invariant: string;
  status: 'pass' | 'fail' | 'n/a';
  findingIds: string[];
  evidence: string[];
}

export type ProbeVerdict = 'ok' | 'rejected' | 'server-error' | 'ambiguous';

export interface ProbeRow {
  name: string;
  url: string;
  status: number;
  verdict: ProbeVerdict;
  note?: string;
}

export interface Finding {
  id: string;
  severity: Severity;
  target: string;
  title: string;
  detail: string;
  evidence: string[];
  fix: string;
  docsPath: string;
}

export interface TargetResult {
  name: string;
  strategy: Strategy;
  baseUrl: string;
  path: string;
  requests: ProbeRequest[];
  walks: WalkResult[];
  invariants: InvariantResult[];
  probes: ProbeRow[];
  findings: Finding[];
}

export interface Report {
  schemaVersion: typeof SCHEMA_VERSION;
  tool: typeof TOOL_NAME;
  version: string;
  targets: TargetResult[];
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

/** Injectable fetch keeps the engine pure and testable. */
export type FetchImpl = (
  url: string,
  init?: { method?: string; signal?: AbortSignal },
) => Promise<{ status: number; body: string; json?: unknown }>;
