import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { scanUsages } from './scanner/usages.js';
import { scanDeclarations } from './scanner/declarations.js';
import { buildMatrix } from './matrix.js';
import { applyRules } from './rules.js';
import { generateZodSchema } from './codegen/zod.js';
import { SCHEMA_VERSION, summarize, VERSION } from './types.js';
import type { Report } from './types.js';

/**
 * Full scan pipeline: usage scan → declaration scan → matrix → rules → report.
 * Pure & deterministic: same dir → same Report.
 */
export function scanEnvLedger(rootDir: string): Report {
  const dir = resolve(rootDir);
  const { usages, filesScanned } = scanUsages(dir);
  const declarations = scanDeclarations(dir);
  const hasExampleFile = existsSync(resolve(dir, '.env.example'));
  const matrix = buildMatrix(usages, declarations);
  const findings = applyRules({ matrix, declarations, hasExampleFile });

  return {
    schemaVersion: SCHEMA_VERSION,
    tool: 'envledger',
    version: VERSION,
    rootDir: dir,
    filesScanned,
    matrix,
    schemaPreview: generateZodSchema(matrix),
    findings,
    summary: summarize(findings),
  };
}
