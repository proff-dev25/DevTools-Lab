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
            name: 'queuelens',
            version: report.version,
            informationUri: 'https://github.com/queuelens/queuelens',
            rules: ruleIds.map((id) => ({ id, shortDescription: { text: `QueueLens rule ${id}` } })),
          },
        },
        results: report.findings.map((f) => ({
          ruleId: f.id,
          level: f.severity === 'error' ? 'error' : f.severity === 'warning' ? 'warning' : 'note',
          message: { text: `${f.title} — ${f.detail} Fix: ${f.fix}` },
          ...(f.file
            ? {
                locations: [
                  {
                    physicalLocation: {
                      artifactLocation: { uri: f.file },
                      ...(f.line ? { region: { startLine: f.line } } : {}),
                    },
                  },
                ],
              }
            : {}),
        })),
      },
    ],
  };
}
