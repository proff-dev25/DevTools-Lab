#!/usr/bin/env node
import { Command } from 'commander';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  auditRepo,
  reportToJson,
  reportToSarif,
  renderAudit,
  renderFindings,
  renderScenarios,
  renderSummary,
  runScenarios,
  SCHEMA_VERSION,
  SEVERITY_RANK,
  VERSION,
} from '@racebench/engine';
import type { Finding, ScenarioFile, Severity } from '@racebench/engine';

type SeverityFilter = 'error' | 'warning' | 'info';

interface BaselineEntry {
  id: string;
  scenario?: string;
}

function loadBaseline(path?: string): BaselineEntry[] {
  if (!path) return [];
  try {
    const raw = JSON.parse(readFileSync(resolve(path), 'utf8')) as { findings?: BaselineEntry[] };
    return Array.isArray(raw.findings) ? raw.findings : [];
  } catch (err) {
    console.error(`racebench: cannot read baseline ${path}: ${(err as Error).message}`);
    process.exit(2);
  }
}

function filterByBaseline(findings: Finding[], baseline: BaselineEntry[]): Finding[] {
  if (baseline.length === 0) return findings;
  const keys = new Set(baseline.map((b) => (b.scenario ? `${b.id}|${b.scenario}` : b.id)));
  return findings.filter((f) => !keys.has(f.id) && !(f.scenario && keys.has(`${f.id}|${f.scenario}`)));
}

function loadScenarioFile(path: string): ScenarioFile {
  const file = resolve(path);
  if (!existsSync(file)) {
    console.error(`racebench: scenario file not found: ${path}`);
    process.exit(2);
  }
  let raw: ScenarioFile;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8')) as ScenarioFile;
  } catch (err) {
    console.error(`racebench: invalid JSON in ${path}: ${(err as Error).message}`);
    process.exit(2);
  }
  if (!raw.baseUrl || !Array.isArray(raw.scenarios)) {
    console.error(`racebench: ${path} must be { baseUrl: string, scenarios: [...] }`);
    process.exit(2);
  }
  for (const s of raw.scenarios) {
    if (!s.name || !s.burst || !s.burst.method || !s.burst.path) {
      console.error(`racebench: scenario missing name/burst in ${path}`);
      process.exit(2);
    }
    s.burst.count = Math.min(Math.max(Number(s.burst.count ?? 50), 1), 500);
    s.burst.concurrency = Math.min(Math.max(Number(s.burst.concurrency ?? 50), 1), 200);
    for (const inv of s.invariants ?? []) {
      const valid = ['exact-count', 'unique', 'monotonic', 'floor'];
      if (!valid.includes(inv.type)) {
        console.error(`racebench: unknown invariant type "${(inv as { type: string }).type}" (use ${valid.join(', ')})`);
        process.exit(2);
      }
    }
  }
  return raw;
}

const program = new Command();
program
  .name('racebench')
  .description('Concurrency property testing for your API')
  .version(VERSION);

program
  .command('init')
  .description('Write a starter racebench.scenarios.json')
  .action(() => {
    const starter: ScenarioFile = {
      baseUrl: 'http://localhost:3102',
      scenarios: [
        {
          name: 'counter-atomic-increment',
          description: '50 parallel increments must all land (exact-count)',
          setup: [{ method: 'POST', path: '/api/reset' }],
          burst: { method: 'POST', path: '/api/counter', body: { delta: 1 }, count: 50, concurrency: 50 },
          invariants: [{ type: 'exact-count', getUrl: '/api/counter', field: 'value' }],
        },
      ],
    };
    writeFileSync('racebench.scenarios.json', JSON.stringify(starter, null, 2), 'utf8');
    console.log('racebench: wrote racebench.scenarios.json — edit it, then run `racebench run`');
  });

program
  .command('list')
  .description('List scenarios from a config')
  .option('--config <file>', 'scenario file', 'racebench.scenarios.json')
  .action((opts: { config: string }) => {
    const file = loadScenarioFile(opts.config);
    console.log(`baseUrl: ${file.baseUrl}`);
    for (const s of file.scenarios) {
      console.log(
        `  ${s.name}  ${s.burst.method} ${s.burst.path} ×${s.burst.count} (c=${s.burst.concurrency})  invariants: ${(s.invariants ?? []).map((i) => i.type).join(', ') || 'none'}`,
      );
    }
  });

program
  .command('run')
  .description('Run the scenarios and evaluate invariants')
  .option('--config <file>', 'scenario file', 'racebench.scenarios.json')
  .option('--only <name>', 'run a single scenario')
  .option('--json', 'canonical engine JSON to stdout')
  .option('--sarif', 'SARIF 2.1.0')
  .option('--out <file>', 'write output to file')
  .option('--fail-on <level>', 'error | warning | info', 'error')
  .option('--baseline <file>', 'ignore findings recorded in the baseline')
  .option('--update-baseline', 'write current findings to the baseline first')
  .action(
    async (
      opts: {
        config: string;
        only?: string;
        json?: boolean;
        sarif?: boolean;
        out?: string;
        failOn: SeverityFilter;
        baseline?: string;
        updateBaseline?: boolean;
      },
    ) => {
      if (!['error', 'warning', 'info'].includes(opts.failOn)) {
        console.error(`racebench: invalid --fail-on "${opts.failOn}"`);
        process.exit(2);
      }
      const file = loadScenarioFile(opts.config);
      let report = await runScenarios(file, undefined, opts.only);

      if (opts.updateBaseline && opts.baseline) {
        writeFileSync(
          resolve(opts.baseline),
          JSON.stringify(
            {
              schemaVersion: 1,
              tool: 'racebench',
              findings: report.findings.map((f) => ({
                id: f.id,
                ...(f.scenario ? { scenario: f.scenario } : {}),
              })),
            },
            null,
            2,
          ),
          'utf8',
        );
      }
      const baseline = loadBaseline(opts.baseline);
      const remaining = filterByBaseline(report.findings, baseline);
      report = {
        ...report,
        findings: remaining,
        summary: {
          errors: remaining.filter((f) => f.severity === 'error').length,
          warnings: remaining.filter((f) => f.severity === 'warning').length,
          info: remaining.filter((f) => f.severity === 'info').length,
          total: remaining.length,
        },
      };

      if (opts.sarif) {
        const sarif = JSON.stringify(reportToSarif(report), null, 2);
        if (opts.out) writeFileSync(resolve(opts.out), sarif, 'utf8');
        else console.log(sarif);
      } else if (opts.json) {
        const json = reportToJson(report);
        if (opts.out) writeFileSync(resolve(opts.out), json, 'utf8');
        else console.log(json);
      } else {
        console.log(renderSummary(report));
        console.log(renderScenarios(report));
        console.log('');
        console.log(renderFindings(report));
      }
      const threshold = SEVERITY_RANK[opts.failOn as Severity];
      process.exit(remaining.some((f) => SEVERITY_RANK[f.severity] >= threshold) ? 1 : 0);
    },
  );

program
  .command('audit')
  .description('Scan a repo for mutating endpoints lacking concurrency guards')
  .argument('[dir]', 'directory to scan', '.')
  .option('--json', 'canonical engine JSON')
  .option('--sarif', 'SARIF 2.1.0')
  .option('--out <file>', 'write output to file')
  .option('--fail-on <level>', 'error | warning | info', 'warning')
  .action(
    (
      dir: string,
      opts: { json?: boolean; sarif?: boolean; out?: string; failOn: SeverityFilter },
    ) => {
      if (!['error', 'warning', 'info'].includes(opts.failOn)) {
        console.error(`racebench: invalid --fail-on "${opts.failOn}"`);
        process.exit(2);
      }
      const { result, findings } = auditRepo(resolve(dir));
      const report = {
        schemaVersion: SCHEMA_VERSION,
        tool: 'racebench' as const,
        version: VERSION,
        scenarios: [],
        audit: result,
        findings,
        summary: {
          errors: findings.filter((f) => f.severity === 'error').length,
          warnings: findings.filter((f) => f.severity === 'warning').length,
          info: findings.filter((f) => f.severity === 'info').length,
          total: findings.length,
        },
      };
      if (opts.sarif) {
        const sarif = JSON.stringify(reportToSarif(report), null, 2);
        if (opts.out) writeFileSync(resolve(opts.out), sarif, 'utf8');
        else console.log(sarif);
      } else if (opts.json) {
        const json = reportToJson(report);
        if (opts.out) writeFileSync(resolve(opts.out), json, 'utf8');
        else console.log(json);
      } else {
        console.log(renderSummary(report));
        console.log(renderAudit(report));
        console.log('');
        console.log(renderFindings(report));
      }
      const threshold = SEVERITY_RANK[opts.failOn as Severity];
      process.exit(findings.some((f) => SEVERITY_RANK[f.severity] >= threshold) ? 1 : 0);
    },
  );

program.parseAsync(process.argv).catch((err: Error) => {
  console.error(`racebench: ${err.message}`);
  process.exit(2);
});
