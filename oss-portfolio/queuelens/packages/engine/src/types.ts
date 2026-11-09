/**
 * QueueLens engine — single source of truth for all contracts.
 * Pure & deterministic: same repo → byte-identical findings.
 */

export const VERSION = '0.1.0';
export const SCHEMA_VERSION = 1 as const;
export const TOOL_NAME = 'queuelens' as const;

export type Severity = 'error' | 'warning' | 'info';
export type SourceKind = 'bullmq' | 'rabbitmq';

export interface GraphNode {
  id: string;
  kind: 'queue' | 'exchange';
  name: string;
  source: SourceKind;
  file: string;
  line: number;
  unresolved?: boolean;
}

export interface WorkerNode {
  id: string;
  queueName: string;
  source: SourceKind;
  file: string;
  line: number;
  handlers: string[];
  opts: { concurrency?: number; removeOnFail?: boolean };
}

export interface ProducerCall {
  id: string;
  kind: 'enqueue' | 'publish';
  target: string;
  jobName?: string;
  repeatPattern?: string;
  hasJobId: boolean;
  attempts?: number;
  hasBackoff: boolean;
  hasRemoveOnFail: boolean;
  file: string;
  line: number;
  source: SourceKind;
}

export interface Binding {
  queue: string;
  exchange: string;
  pattern?: string;
  file: string;
  line: number;
}

export interface TopologyGraph {
  nodes: GraphNode[];
  workers: WorkerNode[];
  producers: ProducerCall[];
  bindings: Binding[];
  /** Files (or channel scopes) where channel.prefetch(n) was found. */
  prefetchScopes: string[];
}

export interface Finding {
  id: string;
  severity: Severity;
  title: string;
  detail: string;
  file?: string;
  line?: number;
  fix: string;
  docsPath: string;
}

export interface Report {
  schemaVersion: typeof SCHEMA_VERSION;
  tool: typeof TOOL_NAME;
  version: string;
  rootDir: string;
  filesScanned: number;
  graph: TopologyGraph;
  findings: Finding[];
  summary: { errors: number; warnings: number; info: number; total: number };
}

export interface ProbeQueueStats {
  queue: string;
  waiting: number;
  active: number;
  failed: number;
  completed: number;
  delayed: number;
  repeat: number;
}

export interface ProbeReport {
  redisUrl: string;
  queues: ProbeQueueStats[];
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
