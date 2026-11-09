/** Mirrors @envledger/engine's Report contract (schemaVersion 1) for rendering only. */

export type Severity = 'error' | 'warning' | 'info';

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

export interface MatrixRow {
  name: string;
  used: boolean;
  usageCount: number;
  usageFiles: string[];
  sources: Record<string, boolean>;
  secret: boolean;
  typeGuess: string;
  findingIds: string[];
}

export interface Report {
  schemaVersion: number;
  tool: string;
  version: string;
  rootDir: string;
  filesScanned: number;
  matrix: MatrixRow[];
  schemaPreview: string;
  findings: Finding[];
  summary: { errors: number; warnings: number; info: number; total: number };
}
