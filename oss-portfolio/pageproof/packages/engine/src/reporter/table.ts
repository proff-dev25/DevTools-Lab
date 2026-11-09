import type { Report } from '../types.js';

const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';
const DIM = '\x1b[2m';
const ROSE = '\x1b[31m';
const AMBER = '\x1b[33m';
const GREEN = '\x1b[32m';
const VIOLET = '\x1b[35m';

const SEV_COLOR = (s: string) => (s === 'error' ? ROSE : s === 'warning' ? AMBER : VIOLET);

export function renderSummary(report: Report): string {
  const s = report.summary;
  return `${BOLD}pageproof${RESET} v${report.version} · ${report.targets.length} target(s)\n` +
    `${ROSE}${s.errors} errors${RESET} · ${AMBER}${s.warnings} warnings${RESET} · ${VIOLET}${s.info} info${RESET} · ${s.total} findings`;
}

export function renderInvariantTable(report: Report): string {
  const lines: string[] = [];
  for (const target of report.targets) {
    lines.push(`\n${BOLD}${target.name}${RESET} ${DIM}(${target.strategy} · ${target.path})${RESET}`);
    for (const inv of target.invariants) {
      const mark =
        inv.status === 'pass'
          ? `${GREEN}PASS${RESET}`
          : inv.status === 'fail'
            ? `${ROSE}FAIL${RESET}`
            : `${DIM}n/a${RESET}`;
      lines.push(`  ${mark}  ${inv.invariant}${inv.findingIds.length ? `  [${inv.findingIds.join(', ')}]` : ''}`);
    }
    for (const probe of target.probes) {
      const color =
        probe.verdict === 'ok'
          ? GREEN
          : probe.verdict === 'rejected'
            ? DIM
            : probe.verdict === 'ambiguous'
              ? AMBER
              : ROSE;
      lines.push(`      ${probe.name.padEnd(18)} ${color}${probe.status}${RESET} ${DIM}${probe.note ?? ''}${RESET}`);
    }
  }
  return lines.join('\n');
}

export function renderFindingsTable(report: Report): string {
  const findings = report.findings;
  if (findings.length === 0) return `${GREEN}All invariants hold — pagination proven correct.${RESET}`;
  return findings
    .map(
      (f) =>
        `\n${BOLD}${f.id}${RESET} ${SEV_COLOR(f.severity)}${f.severity.toUpperCase().padEnd(7)}${RESET} ${DIM}[${f.target}]${RESET} ${f.title}\n${DIM}  ${f.detail}${RESET}\n  evidence: ${f.evidence.join(' | ') || 'n/a'}\n  ${GREEN}fix:${RESET} ${f.fix}`,
    )
    .join('\n');
}

export { RESET, BOLD, DIM };
