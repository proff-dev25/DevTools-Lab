import type { Report } from '../types.js';

const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';
const DIM = '\x1b[2m';
const ROSE = '\x1b[31m';
const AMBER = '\x1b[33m';
const GREEN = '\x1b[32m';
const VIOLET = '\x1b[35m';
const CYAN = '\x1b[36m';

const SEV_COLOR = (s: string) => (s === 'error' ? ROSE : s === 'warning' ? AMBER : VIOLET);

export function renderSummary(report: Report): string {
  const s = report.summary;
  const part = report.scenarios.length > 0 ? `${report.scenarios.length} scenario(s)` : `${report.audit?.routesScanned ?? 0} route(s) audited`;
  return `${BOLD}racebench${RESET} v${report.version} · ${part}\n` +
    `${ROSE}${s.errors} errors${RESET} · ${AMBER}${s.warnings} warnings${RESET} · ${VIOLET}${s.info} info${RESET} · ${s.total} findings`;
}

export function renderScenarios(report: Report): string {
  const lines: string[] = [];
  for (const sc of report.scenarios) {
    const failed = sc.invariants.filter((i) => i.status === 'fail').length;
    const mark = failed > 0 ? `${ROSE}FAIL${RESET}` : `${GREEN}PASS${RESET}`;
    lines.push(`\n${mark}  ${BOLD}${sc.name}${RESET}`);
    for (const inv of sc.invariants) {
      const m = inv.status === 'pass' ? `${GREEN}  ✓${RESET}` : `${ROSE}  ✗${RESET}`;
      lines.push(`${m} ${inv.spec.type}${inv.findingIds.length ? `  [${inv.findingIds.join(', ')}]` : ''}`);
      for (const ev of inv.evidence) lines.push(`${DIM}     ${ev}${RESET}`);
    }
  }
  return lines.join('\n');
}

export function renderAudit(report: Report): string {
  if (!report.audit) return '';
  const lines: string[] = [`${DIM}audit:${RESET}`];
  for (const r of report.audit.routes) {
    const mark = r.guarded ? `${GREEN}guarded${RESET}` : `${ROSE}RB005  ${RESET}`;
    lines.push(`  ${mark} ${r.method.padEnd(7)} ${r.route.padEnd(28)} ${DIM}${r.file}:${r.line}${r.signals.length ? ` · signals: ${r.signals.join(', ')}` : ''}${RESET}`);
  }
  return lines.join('\n');
}

export function renderFindings(report: Report): string {
  if (report.findings.length === 0) return `${GREEN}All invariants hold — concurrency proven.${RESET}`;
  return report.findings
    .map((f) => {
      const loc = f.scenario ? ` [${f.scenario}]` : '';
      return `\n${BOLD}${f.id}${RESET} ${SEV_COLOR(f.severity)}${f.severity.toUpperCase().padEnd(7)}${RESET} ${f.title}${loc}\n${DIM}  ${f.detail}${RESET}\n${f.evidence.length ? `  evidence: ${f.evidence.join(' | ')}\n` : ''}  ${CYAN}fix:${RESET} ${f.fix}`;
    })
    .join('\n');
}

export { RESET, BOLD, DIM };
