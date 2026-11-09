#!/usr/bin/env node
import { Command } from 'commander';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  applyRules,
  buildMatrix,
  generateZodSchema,
  reportToJson,
  reportToSarif,
  renderFindingsTable,
  renderMatrixTable,
  renderSummary,
  scanDeclarations,
  scanEnvLedger,
  scanUsages,
  SEVERITY_RANK,
  VERSION,
} from '@envledger/engine';
import type { Finding, Severity } from '@envledger/engine';

type SeverityFilter = 'error' | 'warning' | 'info';

interface BaselineEntry {
  id: string;
  file?: string;
}

function loadBaseline(path: string | undefined): BaselineEntry[] {
  if (!path) return [];
  try {
    const raw = JSON.parse(readFileSync(resolve(path), 'utf8')) as {
      findings?: BaselineEntry[];
    };
    return Array.isArray(raw.findings) ? raw.findings : [];
  } catch (err) {
    console.error(`envledger: cannot read baseline ${path}: ${(err as Error).message}`);
    process.exit(2);
  }
}

function filterByBaseline(findings: Finding[], baseline: BaselineEntry[]): Finding[] {
  if (baseline.length === 0) return findings;
  const keys = new Set(baseline.map((b) => (b.file ? `${b.id}|${b.file}` : b.id)));
  return findings.filter((f) => !keys.has(f.id) && !(f.file && keys.has(`${f.id}|${f.file}`)));
}

function gateExitCode(findings: Finding[], failOn: SeverityFilter): number {
  const threshold = SEVERITY_RANK[failOn as Severity];
  return findings.some((f) => SEVERITY_RANK[f.severity] >= threshold) ? 1 : 0;
}

function writeOut(out: string | undefined, content: string): void {
  if (out) writeFileSync(resolve(out), content, 'utf8');
}

const program = new Command();
program.name('envledger').description('The environment-variable contract auditor').version(VERSION);

program
  .command('scan')
  .description('Scan a directory and print the env drift matrix + findings')
  .argument('[dir]', 'project directory to scan', '.')
  .option('--json', 'print canonical engine JSON')
  .option('--sarif', 'print SARIF 2.1.0 (with --out writes to file)')
  .option('--out <file>', 'write output to file instead of stdout')
  .action((dir: string, opts: { json?: boolean; sarif?: boolean; out?: string }) => {
    const report = scanEnvLedger(resolve(dir));
    if (opts.sarif) {
      const sarif = JSON.stringify(reportToSarif(report), null, 2);
      if (opts.out) writeOut(opts.out, sarif);
      else console.log(sarif);
      return;
    }
    if (opts.json) {
      const json = reportToJson(report);
      if (opts.out) writeOut(opts.out, json);
      else console.log(json);
      return;
    }
    console.log(renderSummary(report));
    console.log('');
    console.log(renderMatrixTable(report.matrix));
    console.log('');
    console.log(renderFindingsTable(report.findings));
    if (opts.out) writeOut(opts.out, reportToJson(report));
  });

program
  .command('audit')
  .description('Scan and gate: exit 1 when findings >= --fail-on (CI fail gate)')
  .argument('[dir]', 'project directory to scan', '.')
  .option('--fail-on <level>', 'severity threshold: error | warning | info', 'error')
  .option('--json', 'print canonical engine JSON')
  .option('--sarif', 'print SARIF 2.1.0')
  .option('--out <file>', 'write output to file')
  .option('--baseline <file>', 'ignore findings recorded in this baseline')
  .option('--update-baseline', 'write current findings to the baseline file first')
  .action(
    (
      dir: string,
      opts: {
        failOn: SeverityFilter;
        json?: boolean;
        sarif?: boolean;
        out?: string;
        baseline?: string;
        updateBaseline?: boolean;
      },
    ) => {
      if (!['error', 'warning', 'info'].includes(opts.failOn)) {
        console.error(`envledger: invalid --fail-on "${opts.failOn}" (use error|warning|info)`);
        process.exit(2);
      }
      const baselinePath = opts.baseline;
      const report = scanEnvLedger(resolve(dir));

      if (opts.updateBaseline && baselinePath) {
        writeFileSync(
          resolve(baselinePath),
          JSON.stringify(
            {
              schemaVersion: 1,
              tool: 'envledger',
              findings: report.findings.map((f) => ({ id: f.id, ...(f.file ? { file: f.file } : {}) })),
            },
            null,
            2,
          ),
          'utf8',
        );
      }
      const baseline = loadBaseline(baselinePath);

      const remaining = filterByBaseline(report.findings, baseline);
      const gated = { ...report, findings: remaining, summary: { ...report.summary } };
      gated.summary = {
        errors: remaining.filter((f) => f.severity === 'error').length,
        warnings: remaining.filter((f) => f.severity === 'warning').length,
        info: remaining.filter((f) => f.severity === 'info').length,
        total: remaining.length,
      };

      if (opts.sarif) {
        const sarif = JSON.stringify(reportToSarif(gated), null, 2);
        if (opts.out) writeOut(opts.out, sarif);
        else console.log(sarif);
      } else if (opts.json) {
        const json = reportToJson(gated);
        if (opts.out) writeOut(opts.out, json);
        else console.log(json);
      } else {
        console.log(renderSummary(gated));
        console.log('');
        console.log(renderFindingsTable(remaining));
        if (opts.out) writeOut(opts.out, reportToJson(gated));
      }
      process.exit(gateExitCode(remaining, opts.failOn));
    },
  );

program
  .command('codegen')
  .description('Generate a typed Zod env schema from the ledger')
  .argument('[dir]', 'project directory to scan', '.')
  .requiredOption('-o, --out <file>', 'output file for the generated schema', 'env.schema.ts')
  .option('--format <format>', 'schema format', 'zod')
  .action((dir: string, opts: { out: string; format: string }) => {
    if (opts.format !== 'zod') {
      console.error(`envledger: unsupported format "${opts.format}" (only zod for now)`);
      process.exit(2);
    }
    const report = scanEnvLedger(resolve(dir));
    const schema = report.schemaPreview;
    writeOut(opts.out, schema);
    console.log(`envledger: wrote ${opts.out} (${report.matrix.length} variables)`);
  });

program
  .command('snapshot')
  .description('Write a snapshot of the current env contract')
  .argument('[dir]', 'project directory to scan', '.')
  .requiredOption('-o, --out <file>', 'snapshot output file', 'envledger.snapshot.json')
  .action((dir: string, opts: { out: string }) => {
    const report = scanEnvLedger(resolve(dir));
    const snapshot = {
      schemaVersion: 1,
      tool: 'envledger',
      vars: Object.fromEntries(
        report.matrix.map((row) => [
          row.name,
          {
            used: row.used,
            secret: row.secret,
            typeGuess: row.typeGuess,
            sources: Object.entries(row.sources)
              .filter(([, v]) => v)
              .map(([k]) => k),
          },
        ]),
      ),
    };
    writeOut(opts.out, JSON.stringify(snapshot, null, 2));
    console.log(`envledger: snapshot written to ${opts.out} (${report.matrix.length} variables)`);
  });

program
  .command('diff')
  .description('Diff the current env contract against a snapshot')
  .argument('[dir]', 'project directory to scan', '.')
  .requiredOption('--against <file>', 'snapshot file produced by `envledger snapshot`')
  .action((dir: string, opts: { against: string }) => {
    let snapshot: { vars: Record<string, unknown> };
    try {
      snapshot = JSON.parse(readFileSync(resolve(opts.against), 'utf8'));
    } catch (err) {
      console.error(`envledger: cannot read snapshot ${opts.against}: ${(err as Error).message}`);
      process.exit(2);
    }
    const report = scanEnvLedger(resolve(dir));
    const current = Object.fromEntries(
      report.matrix.map((row) => [
        row.name,
        {
          used: row.used,
          secret: row.secret,
          typeGuess: row.typeGuess,
          sources: Object.entries(row.sources)
            .filter(([, v]) => v)
            .map(([k]) => k),
        },
      ]),
    );

    const added = Object.keys(current).filter((k) => !(k in snapshot.vars));
    const removed = Object.keys(snapshot.vars).filter((k) => !(k in current));
    const changed = Object.keys(current).filter((k) => {
      if (!(k in snapshot.vars)) return false;
      return JSON.stringify(current[k]) !== JSON.stringify(snapshot.vars[k]);
    });

    let drift = false;
    if (added.length) {
      drift = true;
      console.log(`\x1b[32mADDED:\x1b[0m   ${added.join(', ')}`);
    }
    if (removed.length) {
      drift = true;
      console.log(`\x1b[31mREMOVED:\x1b[0m ${removed.join(', ')}`);
    }
    if (changed.length) {
      drift = true;
      console.log(`\x1b[33mCHANGED:\x1b[0m ${changed.join(', ')}`);
    }
    if (!drift) console.log('\x1b[32mNo env contract drift.\x1b[0m');
    process.exit(drift ? 1 : 0);
  });

program.parseAsync(process.argv).catch((err: Error) => {
  console.error(`envledger: ${err.message}`);
  process.exit(2);
});

// Re-exported for scripts/verify.sh introspection.
export { applyRules, buildMatrix, generateZodSchema, scanDeclarations, scanUsages };
