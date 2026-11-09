/** Mirrors @pageproof/engine's Report contract (schemaVersion 1) for rendering only. */

export type Severity = 'error' | 'warning' | 'info';

export interface WalkItem {
  page: number;
  index: number;
  itemId: string;
}

export interface WalkResult {
  label: string;
  pages: { url: string; status: number }[];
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

export interface ProbeRow {
  name: string;
  url: string;
  status: number;
  verdict: 'ok' | 'rejected' | 'server-error' | 'ambiguous';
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
  strategy: string;
  baseUrl: string;
  path: string;
  requests: unknown[];
  walks: WalkResult[];
  invariants: InvariantResult[];
  probes: ProbeRow[];
  findings: Finding[];
}

export interface Report {
  schemaVersion: number;
  tool: string;
  version: string;
  targets: TargetResult[];
  findings: Finding[];
  summary: { errors: number; warnings: number; info: number; total: number };
}
