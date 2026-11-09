/**
 * EnvLedger engine — single source of truth for all contracts.
 * Pure & deterministic: same input directory → byte-identical Report.
 */

export const VERSION = '0.1.0';
export const SCHEMA_VERSION = 1 as const;
export const TOOL_NAME = 'envledger' as const;

export type Severity = 'error' | 'warning' | 'info';

/** Where a variable is *declared* (configuration surfaces). */
export type EnvSource =
  | 'env'
  | 'env-local'
  | 'env-example'
  | 'compose'
  | 'dockerfile'
  | 'workflows';

export const SOURCE_LABELS: Record<EnvSource, string> = {
  'env': '.env',
  'env-local': '.env.local',
  'env-example': '.env.example',
  'compose': 'docker-compose',
  'dockerfile': 'Dockerfile',
  'workflows': 'CI workflows',
};

/** A place in code where the variable is *used*. */
export interface EnvUsage {
  name: string;
  file: string;
  line: number;
  kind: 'process' | 'importmeta';
}

/** A place in configuration where the variable is *declared*. */
export interface EnvDeclaration {
  name: string;
  source: EnvSource;
  file: string;
  line: number;
  valueEmpty: boolean;
  rawValue: string | null;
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

export type TypeGuess = 'int' | 'bool' | 'url' | 'string';

export interface Classification {
  secret: boolean;
  typeGuess: TypeGuess;
}

/** One row of the drift matrix — everything EnvLedger knows about a variable. */
export interface MatrixRow {
  name: string;
  used: boolean;
  usageCount: number;
  usageFiles: string[];
  sources: Record<EnvSource, boolean>;
  secret: boolean;
  typeGuess: TypeGuess;
  findingIds: string[];
}

export interface Report {
  schemaVersion: typeof SCHEMA_VERSION;
  tool: typeof TOOL_NAME;
  version: string;
  rootDir: string;
  filesScanned: number;
  matrix: MatrixRow[];
  /** Zod schema generated from this report so the UI can display it without re-running codegen. */
  schemaPreview: string;
  findings: Finding[];
  summary: { errors: number; warnings: number; info: number; total: number };
}

export const SEVERITY_RANK: Record<Severity, number> = {
  info: 0,
  warning: 1,
  error: 2,
};

export function summarize(findings: Finding[]): Report['summary'] {
  const errors = findings.filter((f) => f.severity === 'error').length;
  const warnings = findings.filter((f) => f.severity === 'warning').length;
  const info = findings.filter((f) => f.severity === 'info').length;
  return { errors, warnings, info, total: findings.length };
}
