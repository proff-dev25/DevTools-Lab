/** Mirrors @queuelens/engine's Report contract (schemaVersion 1) for rendering only. */

export type Severity = 'error' | 'warning' | 'info';

export interface GraphNode {
  id: string;
  kind: 'queue' | 'exchange';
  name: string;
  source: string;
  file: string;
  line: number;
  unresolved?: boolean;
}

export interface WorkerNode {
  id: string;
  queueName: string;
  source: string;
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
  source: string;
}

export interface Binding {
  queue: string;
  exchange: string;
  pattern?: string;
  file: string;
  line: number;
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

export interface ProbeQueueStats {
  queue: string;
  waiting: number;
  active: number;
  failed: number;
  completed: number;
  delayed: number;
  repeat: number;
}

export interface Report {
  schemaVersion: number;
  tool: string;
  version: string;
  rootDir: string;
  filesScanned: number;
  graph: {
    nodes: GraphNode[];
    workers: WorkerNode[];
    producers: ProducerCall[];
    bindings: Binding[];
    prefetchScopes: string[];
  };
  findings: Finding[];
  summary: { errors: number; warnings: number; info: number; total: number };
  live?: { redisUrl: string; queues: ProbeQueueStats[] };
}
