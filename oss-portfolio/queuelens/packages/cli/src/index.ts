#!/usr/bin/env node
import { Command } from 'commander';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ProbeError,
  graphToDot,
  reportToJson,
  reportToSarif,
  renderFindings,
  renderSummary,
  renderTopology,
  runRedisProbe,
  scanQueueLens,
  SEVERITY_RANK,
  VERSION,
} from '@queuelens/engine';
import type { Finding, Severity } from '@queuelens/engine';

type SeverityFilter = 'error' | 'warning' | 'info';

interface BaselineEntry {
  id: string;
  file?: string;
}

function loadBaseline(path?: string): BaselineEntry[] {
  if (!path) return [];
  try {
    const raw = JSON.parse(readFileSync(resolve(path), 'utf8')) as { findings?: BaselineEntry[] };
    return Array.isArray(raw.findings) ? raw.findings : [];
  } catch (err) {
    console.error(`queuelens: cannot read baseline ${path}: ${(err as Error).message}`);
    process.exit(2);
  }
}

function filterByBaseline(findings: Finding[], baseline: BaselineEntry[]): Finding[] {
  if (baseline.length === 0) return findings;
  const keys = new Set(baseline.map((b) => (b.file ? `${b.id}|${b.file}` : b.id)));
  return findings.filter((f) => !keys.has(f.id) && !(f.file && keys.has(`${f.id}|${f.file}`)));
}

const program = new Command();
program.name('queuelens').description('X-ray for your BullMQ & RabbitMQ topology').version(VERSION);

program
  .command('scan')
  .description('Scan a repo and print the topology + findings')
  .argument('[dir]', 'project directory to scan', '.')
  .option('--json', 'canonical engine JSON to stdout')
  .option('--sarif', 'SARIF 2.1.0')
  .option('--out <file>', 'write output to file')
  .action((dir: string, opts: { json?: boolean; sarif?: boolean; out?: string }) => {
    const report = scanQueueLens(resolve(dir));
    if (opts.sarif) {
      const sarif = JSON.stringify(reportToSarif(report), null, 2);
      if (opts.out) writeFileSync(resolve(opts.out), sarif, 'utf8');
      else console.log(sarif);
      return;
    }
    if (opts.json) {
      const json = reportToJson(report);
      if (opts.out) writeFileSync(resolve(opts.out), json, 'utf8');
      else console.log(json);
      return;
    }
    console.log(renderSummary(report));
    console.log('');
    console.log(renderTopology(report));
    console.log('');
    console.log(renderFindings(report));
    if (opts.out) writeFileSync(resolve(opts.out), reportToJson(report), 'utf8');
  });

program
  .command('graph')
  .description('Export the topology graph as JSON or Graphviz DOT')
  .argument('[dir]', 'project directory to scan', '.')
  .option('--format <format>', 'json | dot', 'json')
  .option('--out <file>', 'write output to file')
  .action((dir: string, opts: { format: string; out?: string }) => {
    const report = scanQueueLens(resolve(dir));
    let output: string;
    if (opts.format === 'dot') {
      output = graphToDot(report.graph);
    } else if (opts.format === 'json') {
      output = JSON.stringify(report.graph, null, 2);
    } else {
      console.error(`queuelens: unsupported format "${opts.format}" (json|dot)`);
      process.exit(2);
      return;
    }
    if (opts.out) writeFileSync(resolve(opts.out), output, 'utf8');
    else console.log(output);
  });

program
  .command('audit')
  .description('Scan and gate: exit 1 when findings >= --fail-on (CI fail gate)')
  .argument('[dir]', 'project directory to scan', '.')
  .option('--fail-on <level>', 'error | warning | info', 'error')
  .option('--json', 'canonical engine JSON')
  .option('--sarif', 'SARIF 2.1.0')
  .option('--out <file>', 'write output to file')
  .option('--baseline <file>', 'ignore findings recorded in the baseline')
  .option('--update-baseline', 'write current findings to the baseline first')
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
        console.error(`queuelens: invalid --fail-on "${opts.failOn}"`);
        process.exit(2);
      }
      const report = scanQueueLens(resolve(dir));
      if (opts.updateBaseline && opts.baseline) {
        writeFileSync(
          resolve(opts.baseline),
          JSON.stringify(
            {
              schemaVersion: 1,
              tool: 'queuelens',
              findings: report.findings.map((f) => ({ id: f.id, ...(f.file ? { file: f.file } : {}) })),
            },
            null,
            2,
          ),
          'utf8',
        );
      }
      const baseline = loadBaseline(opts.baseline);
      const remaining = filterByBaseline(report.findings, baseline);
      const gated = {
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
        const sarif = JSON.stringify(reportToSarif(gated), null, 2);
        if (opts.out) writeFileSync(resolve(opts.out), sarif, 'utf8');
        else console.log(sarif);
      } else if (opts.json) {
        const json = reportToJson(gated);
        if (opts.out) writeFileSync(resolve(opts.out), json, 'utf8');
        else console.log(json);
      } else {
        console.log(renderSummary(gated));
        console.log('');
        console.log(renderFindings(gated));
      }
      const threshold = SEVERITY_RANK[opts.failOn as Severity];
      process.exit(remaining.some((f) => SEVERITY_RANK[f.severity] >= threshold) ? 1 : 0);
    },
  );

program
  .command('probe')
  .description('Join the static topology with live BullMQ stats from Redis')
  .requiredOption('--redis <url>', 'Redis connection URL')
  .option('--dir <dir>', 'directory to scan for the static topology', '.')
  .option('--json', 'canonical JSON (graph + live stats)')
  .option('--out <file>', 'write output to file')
  .action(async (opts: { redis: string; dir: string; json?: boolean; out?: string }) => {
    try {
      const report = scanQueueLens(resolve(opts.dir));
      const probe = await runRedisProbe(opts.redis);
      const joined = {
        schemaVersion: 1,
        tool: 'queuelens',
        version: VERSION,
        topology: report.graph,
        live: probe,
        findings: report.findings,
        summary: report.summary,
      };
      const payload = JSON.stringify(joined, null, 2);
      if (opts.out) writeFileSync(resolve(opts.out), payload, 'utf8');
      else if (opts.json) console.log(payload);
      else {
        console.log(renderSummary(report));
        console.log('');
        console.log(`${'queue'.padEnd(24)} waiting  active  failed  completed  delayed  repeat`);
        for (const q of probe.queues) {
          console.log(
            `${q.queue.padEnd(24)} ${String(q.waiting).padEnd(8)} ${String(q.active).padEnd(7)} ${String(q.failed).padEnd(7)} ${String(q.completed).padEnd(10)} ${String(q.delayed).padEnd(8)} ${q.repeat}`,
          );
        }
      }
    } catch (err) {
      if (err instanceof ProbeError) {
        console.error(`queuelens: ${err.message}`);
        process.exit(2);
      }
      throw err;
    }
  });

program.parseAsync(process.argv).catch((err: Error) => {
  console.error(`queuelens: ${err.message}`);
  process.exit(2);
});
