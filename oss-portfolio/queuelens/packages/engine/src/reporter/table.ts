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
  return `${BOLD}queuelens${RESET} v${report.version} · ${report.filesScanned} files scanned · ${report.graph.nodes.length} queues/exchanges · ${report.graph.workers.length} workers\n` +
    `${ROSE}${s.errors} errors${RESET} · ${AMBER}${s.warnings} warnings${RESET} · ${VIOLET}${s.info} info${RESET} · ${s.total} findings`;
}

export function renderTopology(report: Report): string {
  const lines: string[] = [];
  lines.push(`${DIM}queues/exchanges:${RESET}`);
  for (const n of report.graph.nodes) {
    lines.push(`  ${n.kind === 'exchange' ? CYAN + 'exchange' + RESET : GREEN + 'queue' + RESET}  ${n.name} ${DIM}(${n.source}, ${n.file})${RESET}`);
  }
  lines.push(`${DIM}workers:${RESET}`);
  for (const w of report.graph.workers) {
    lines.push(`  ${w.queueName} ${DIM}(${w.source}, ${w.file}, handlers: ${w.handlers.join('/') || 'none'})${RESET}`);
  }
  lines.push(`${DIM}producers:${RESET}`);
  for (const p of report.graph.producers) {
    lines.push(`  ${p.kind} → ${p.target}${p.repeatPattern ? ` (repeat: ${p.repeatPattern})` : ''} ${DIM}(${p.file})${RESET}`);
  }
  lines.push(`${DIM}bindings:${RESET}`);
  for (const b of report.graph.bindings) {
    lines.push(`  ${b.exchange} -[${b.pattern ?? '*'}]-> ${b.queue} ${DIM}(${b.file})${RESET}`);
  }
  return lines.join('\n');
}

export function renderFindings(report: Report): string {
  if (report.findings.length === 0) return `${GREEN}No topology findings — flows look healthy.${RESET}`;
  return report.findings
    .map((f) => {
      const loc = f.file ? ` (${f.file}${f.line ? `:${f.line}` : ''})` : '';
      return `\n${BOLD}${f.id}${RESET} ${SEV_COLOR(f.severity)}${f.severity.toUpperCase().padEnd(7)}${RESET} ${f.title}${loc}\n${DIM}  ${f.detail}${RESET}\n  ${CYAN}fix:${RESET} ${f.fix}`;
    })
    .join('\n');
}

export { RESET, BOLD, DIM };
