#!/usr/bin/env node
import { Command } from 'commander';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  DEFAULT_TARGET,
  reportToJson,
  reportToSarif,
  renderFindingsTable,
  renderInvariantTable,
  renderSummary,
  runProbe,
  SEVERITY_RANK,
  VERSION,
} from '@pageproof/engine';
import type { Finding, Severity, TargetConfig } from '@pageproof/engine';

type SeverityFilter = 'error' | 'warning' | 'info';

interface BaselineEntry {
  id: string;
  target?: string;
}

function loadBaseline(path?: string): BaselineEntry[] {
  if (!path) return [];
  try {
    const raw = JSON.parse(readFileSync(resolve(path), 'utf8')) as { findings?: BaselineEntry[] };
    return Array.isArray(raw.findings) ? raw.findings : [];
  } catch (err) {
    console.error(`pageproof: cannot read baseline ${path}: ${(err as Error).message}`);
    process.exit(2);
  }
}

function filterByBaseline(findings: Finding[], baseline: BaselineEntry[]): Finding[] {
  if (baseline.length === 0) return findings;
  const keys = new Set(
    baseline.map((b) => (b.target ? `${b.id}|${b.target}` : b.id)),
  );
  return findings.filter((f) => !keys.has(f.id) && !keys.has(`${f.id}|${f.target}`));
}

interface CliTarget {
  name?: string;
  url?: string;
  path?: string;
  strategy?: string;
  limit?: string;
  pageParam?: string;
  limitParam?: string;
  cursorParam?: string;
  itemsPath?: string;
  totalPath?: string;
  nextCursorPath?: string;
  idPath?: string;
  config?: string;
}

function loadTargets(opts: CliTarget): TargetConfig[] {
  if (opts.config) {
    const file = resolve(opts.config);
    if (!existsSync(file)) {
      console.error(`pageproof: config not found: ${opts.config}`);
      process.exit(2);
    }
    const raw = JSON.parse(readFileSync(file, 'utf8')) as { targets?: Array<Record<string, unknown>> };
    if (!Array.isArray(raw.targets) || raw.targets.length === 0) {
      console.error(`pageproof: config ${opts.config} has no targets`);
      process.exit(2);
    }
    return raw.targets.map((t) => ({ ...DEFAULT_TARGET, ...t }) as TargetConfig);
  }

  if (!opts.url || !opts.path) {
    console.error('pageproof: provide --config <file> or both --url and --path');
    process.exit(2);
  }
  const strategy = (opts.strategy === 'cursor' ? 'cursor' : 'offset') as TargetConfig['strategy'];
  return [
    {
      ...DEFAULT_TARGET,
      name: opts.name ?? `${opts.path} (${strategy})`,
      baseUrl: opts.url,
      path: opts.path,
      strategy,
      ...(opts.limit ? { limit: Number(opts.limit) } : {}),
      ...(opts.pageParam ? { pageParam: opts.pageParam } : {}),
      ...(opts.limitParam ? { limitParam: opts.limitParam } : {}),
      ...(opts.cursorParam ? { cursorParam: opts.cursorParam } : {}),
      ...(opts.itemsPath ? { itemsPath: opts.itemsPath } : {}),
      ...(opts.totalPath ? { totalPath: opts.totalPath } : {}),
      ...(opts.nextCursorPath ? { nextCursorPath: opts.nextCursorPath } : {}),
      ...(opts.idPath ? { idPath: opts.idPath } : {}),
    },
  ];
}

const program = new Command();
program.name('pageproof').description('Pagination correctness prover for REST APIs').version(VERSION);

program
  .command('init')
  .description('Write a starter pageproof.config.json')
  .action(() => {
    const starter = {
      targets: [
        {
          name: 'my-api (offset)',
          baseUrl: 'http://localhost:3000',
          path: '/api/items',
          strategy: 'offset',
          limit: 10,
          maxPages: 25,
          itemsPath: 'items',
          totalPath: 'meta.total',
        },
      ],
    };
    writeFileSync('pageproof.config.json', JSON.stringify(starter, null, 2), 'utf8');
    console.log('pageproof: wrote pageproof.config.json — edit targets, then run `pageproof probe`');
  });

program
  .command('probe')
  .alias('run')
  .description('Run all invariant suites against the configured targets')
  .option('--config <file>', 'probe config JSON (targets[])', 'pageproof.config.json')
  .option('--url <baseUrl>', 'ad-hoc mode: base URL')
  .option('--path <apiPath>', 'ad-hoc mode: endpoint path')
  .option('--name <name>', 'ad-hoc mode: target name')
  .option('--strategy <strategy>', 'ad-hoc mode: offset | cursor')
  .option('--limit <n>', 'ad-hoc mode: page size')
  .option('--items-path <p>', 'dot path to items array in responses')
  .option('--total-path <p>', 'dot path to total (enables PP002)')
  .option('--only <name>', 'probe only the named target')
  .option('--json', 'canonical engine JSON to stdout')
  .option('--sarif', 'SARIF 2.1.0 output')
  .option('--out <file>', 'write output to file')
  .option('--fail-on <level>', 'error | warning | info', 'error')
  .option('--baseline <file>', 'ignore findings recorded in the baseline')
  .option('--update-baseline', 'write current findings to the baseline first')
  .action(
    async (
      opts: CliTarget & {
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
        console.error(`pageproof: invalid --fail-on "${opts.failOn}"`);
        process.exit(2);
      }
      let targets = loadTargets(opts);
      if (opts.only) targets = targets.filter((t) => t.name === opts.only);
      if (targets.length === 0) {
        console.error(`pageproof: no target matched --only "${opts.only}"`);
        process.exit(2);
      }

      const report = await runProbe(targets);

      const baselinePath = opts.baseline;
      if (opts.updateBaseline && baselinePath) {
        writeFileSync(
          resolve(baselinePath),
          JSON.stringify(
            {
              schemaVersion: 1,
              tool: 'pageproof',
              findings: report.findings.map((f) => ({ id: f.id, target: f.target })),
            },
            null,
            2,
          ),
          'utf8',
        );
      }
      const baseline = loadBaseline(baselinePath);
      const remaining = filterByBaseline(report.findings, baseline);
      const gated: typeof report = {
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
        console.log(renderInvariantTable(gated));
        console.log('');
        console.log(renderFindingsTable(gated));
      }

      const threshold = SEVERITY_RANK[opts.failOn as Severity];
      process.exit(
        remaining.some((f) => SEVERITY_RANK[f.severity] >= threshold) ? 1 : 0,
      );
    },
  );

program.parseAsync(process.argv).catch((err: Error) => {
  console.error(`pageproof: ${err.message}`);
  process.exit(2);
});
