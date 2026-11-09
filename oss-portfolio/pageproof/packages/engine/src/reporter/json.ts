import type { Report } from '../types.js';

export function reportToJson(report: Report): string {
  return JSON.stringify(report, null, 2);
}

export function reportToSarif(report: Report): object {
  const ruleIds = [...new Set(report.findings.map((f) => f.id))].sort();
  return {
    $schema:
      'https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'pageproof',
            version: report.version,
            informationUri: 'https://github.com/pageproof/pageproof',
            rules: ruleIds.map((id) => ({ id, shortDescription: { text: `PageProof rule ${id}` } })),
          },
        },
        results: report.findings.map((f) => ({
          ruleId: f.id,
          level: f.severity === 'error' ? 'error' : f.severity === 'warning' ? 'warning' : 'note',
          message: {
            text: `[${f.target}] ${f.title} — ${f.detail} Evidence: ${f.evidence.join(' | ') || 'n/a'} Fix: ${f.fix}`,
          },
        })),
      },
    ],
  };
}
