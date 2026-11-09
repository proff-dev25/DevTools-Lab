import type { Report } from '../types.js';

/** Canonical JSON reporter — the contract the UI renders (parity by construction). */
export function reportToJson(report: Report): string {
  return JSON.stringify(report, null, 2);
}

export interface SarifResult {
  ruleId: string;
  level: 'error' | 'warning' | 'note';
  message: { text: string };
  locations?: Array<{
    physicalLocation: {
      artifactLocation: { uri: string };
      region?: { startLine: number };
    };
  }>;
}

/** Valid SARIF 2.1.0 for GitHub code scanning. */
export function reportToSarif(report: Report): object {
  const ruleIds = [...new Set(report.findings.map((f) => f.id))].sort();
  const results: SarifResult[] = report.findings.map((f) => ({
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
  }));

  return {
    $schema:
      'https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'envledger',
            version: report.version,
            informationUri: 'https://github.com/envledger/envledger',
            rules: ruleIds.map((id) => ({
              id,
              shortDescription: { text: `EnvLedger rule ${id}` },
            })),
          },
        },
        results,
      },
    ],
  };
}
