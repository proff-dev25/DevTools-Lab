import type { Finding, MatrixRow, Report } from '../types.js';
import { SOURCE_LABELS } from '../types.js';
import type { EnvSource } from '../types.js';

const RESET = '\x1b[0m';
const DIM = '\x1b[2m';
const BOLD = '\x1b[1m';
const ROSE = '\x1b[31m';
const AMBER = '\x1b[33m';
const GREEN = '\x1b[32m';
const VIOLET = '\x1b[35m';
const CYAN = '\x1b[36m';

function colorForSeverity(severity: Finding['severity']): string {
  return severity === 'error' ? ROSE : severity === 'warning' ? AMBER : VIOLET;
}

function pad(s: string, n: number): string {
  return s.length >= n ? s : s + ' '.repeat(n - s.length);
}

function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

const ORDER: EnvSource[] = ['env-example', 'env', 'env-local', 'compose', 'dockerfile', 'workflows'];

export function renderMatrixTable(matrix: MatrixRow[]): string {
  const header =
    `${DIM}${pad('VARIABLE', 26)} USED  ${ORDER.map((s) => pad(shortLabel(s), 8)).join('')} TYPE     SECRET${RESET}`;
  const rows = matrix.map((row) => {
    const marks = ORDER.map((s) => pad(row.sources[s] ? '✓' : '·', 8)).join('');
    const used = row.used ? `${GREEN}✓${RESET}     ` : `${DIM}·${RESET}     `;
    const secret = row.secret ? `${AMBER}yes${RESET}` : DIM + 'no' + RESET;
    return `${pad(truncate(row.name, 25), 26)} ${used}${marks} ${pad(row.typeGuess, 8)} ${secret}`;
  });
  return [header, rows.join('\n')].join('\n');
}

function shortLabel(source: EnvSource): string {
  switch (source) {
    case 'env-example':
      return 'EX';
    case 'env':
      return 'ENV';
    case 'env-local':
      return 'LOCAL';
    case 'compose':
      return 'COMPOSE';
    case 'dockerfile':
      return 'DOCKER';
    case 'workflows':
      return 'CI';
  }
}

export function renderFindingsTable(findings: Finding[]): string {
  if (findings.length === 0) return `${GREEN}No findings — the env contract is clean.${RESET}`;
  return findings
    .map((f) => {
      const sev = `${colorForSeverity(f.severity)}${f.severity.toUpperCase().padEnd(7)}${RESET}`;
      const loc = f.file ? ` (${f.file}${f.line ? `:${f.line}` : ''})` : '';
      return `\n${BOLD}${f.id}${RESET} ${sev} ${f.title}${loc}\n${DIM}  ${truncate(f.detail, 110)}${RESET}\n  ${CYAN}fix:${RESET} ${f.fix}`;
    })
    .join('\n');
}

export function renderSummary(report: Report): string {
  const s = report.summary;
  return `${BOLD}envledger${RESET} v${report.version} · ${report.filesScanned} files scanned · ${report.matrix.length} variables\n` +
    `${ROSE}${s.errors} errors${RESET} · ${AMBER}${s.warnings} warnings${RESET} · ${VIOLET}${s.info} info${RESET} · ${s.total} findings`;
}

export { SOURCE_LABELS, DIM, BOLD, RESET };
