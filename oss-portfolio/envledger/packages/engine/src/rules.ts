import type { EnvDeclaration, EnvSource, Finding, MatrixRow } from './types.js';
import { isPlaceholderValue } from './classify.js';

const DOC = (id: string) => `docs/index.md#${id.toLowerCase()}`;

interface RuleContext {
  matrix: MatrixRow[];
  declarations: EnvDeclaration[];
  hasExampleFile: boolean;
}

/**
 * The EnvLedger rule pack. Each rule is a pure function over the scan result;
 * every finding carries id, severity, explanation, fix recipe and docs link.
 */
export function applyRules(ctx: RuleContext): Finding[] {
  const findings: Finding[] = [];
  const { matrix, declarations, hasExampleFile } = ctx;

  for (const row of matrix) {
    const decls = declarations.filter((d) => d.name === row.name);
    const used = row.used;

    // ENV001 — used but declared nowhere. The classic prod incident.
    if (used && !Object.values(row.sources).some(Boolean)) {
      findings.push({
        id: 'ENV001',
        severity: 'error',
        title: `Used but never declared: ${row.name}`,
        detail: `${row.usageCount} use(s) of ${row.name} in code (${row.usageFiles.join(', ')}) but no declaration in .env*, docker-compose, Dockerfile or CI workflows. Deployments will boot with ${row.name}=undefined.`,
        file: row.usageFiles[0],
        fix: `Add ${row.name} to .env.example and to every environment that runs this code (compose, Dockerfile/ARG, CI secrets).`,
        docsPath: DOC('ENV001'),
      });
    }

    // ENV002 — declared but never used. Dead weight / secret rot.
    if (!used && Object.values(row.sources).some(Boolean)) {
      findings.push({
        id: 'ENV002',
        severity: 'warning',
        title: `Declared but never used: ${row.name}`,
        detail: `${row.name} appears in ${sourceList(row.sources)} but no code reads it. Dead configuration rots fast and leaks secrets slowly.`,
        fix: `Remove ${row.name} from the declaring files, or wire the code that should consume it.`,
        docsPath: DOC('ENV002'),
      });
    }

    // ENV003 — used and declared somewhere, but missing from .env.example.
    if (used && Object.values(row.sources).some(Boolean) && !row.sources['env-example'] && hasExampleFile) {
      findings.push({
        id: 'ENV003',
        severity: 'error',
        title: `Missing from .env.example: ${row.name}`,
        detail: `${row.name} is used in code and declared in ${sourceList(row.sources)}, but a fresh contributor copying .env.example will boot without it.`,
        fix: `Add ${row.name}= to .env.example (placeholder value only — never a real secret).`,
        docsPath: DOC('ENV003'),
      });
    }

    // ENV004 — secret hygiene.
    if (row.secret) {
      const literal = decls.filter(
        (d) => d.rawValue !== null && d.rawValue.length > 0 && !isPlaceholderValue(d.rawValue),
      );
      const warnSources: EnvSource[] = ['workflows', 'compose', 'dockerfile', 'env-example'];
      const worst = literal.find((d) => warnSources.includes(d.source));
      const info = literal.find((d) => !warnSources.includes(d.source));
      if (worst) {
        findings.push({
          id: 'ENV004',
          severity: 'warning',
          title: `Possible committed secret: ${row.name}`,
          detail: `${row.name} looks like a secret and has a literal value in ${worst.file}. Config surfaces like this are routinely committed.`,
          file: worst.file.split('#')[0],
          line: worst.line,
          fix: `Replace the value with a placeholder and inject the real secret via CI secrets / a secret manager.`,
          docsPath: DOC('ENV004'),
        });
      } else if (info) {
        findings.push({
          id: 'ENV004',
          severity: 'info',
          title: `Secret value present in ${info.file}`,
          detail: `${row.name} holds a literal value in ${info.file}. Ensure that file is gitignored and never shared in PRs or screenshots.`,
          file: info.file,
          line: info.line,
          fix: `Keep real secrets only in .env (gitignored) or a secret manager; keep placeholders in .env.example.`,
          docsPath: DOC('ENV004'),
        });
      }
    }

    // ENV005 — type-guessable → invites the codegen schema.
    if (used && row.typeGuess !== 'string') {
      findings.push({
        id: 'ENV005',
        severity: 'info',
        title: `Type-guessable: ${row.name} looks like ${row.typeGuess}`,
        detail: `${row.name} is read ${row.usageCount} time(s) and its declared value parses as ${row.typeGuess}. Runtime validation would catch a bad value at boot instead of mid-request.`,
        fix: `Include ${row.name} in your env schema (try: envledger codegen --zod).`,
        docsPath: DOC('ENV005'),
      });
    }

    // ENV006 — the same name, two different meanings.
    const distinctValues = [
      ...new Set(decls.filter((d) => d.rawValue !== null).map((d) => d.rawValue as string)),
    ];
    if (distinctValues.length >= 2) {
      findings.push({
        id: 'ENV006',
        severity: 'warning',
        title: `Conflicting values for ${row.name}`,
        detail: `${row.name} is declared with ${distinctValues.length} different values across files: ${decls
          .filter((d) => d.rawValue !== null)
          .map((d) => `${d.file}="${d.rawValue}"`)
          .join(', ')}. Different environments will behave differently in ways nobody reviewed.`,
        fix: `Pick one canonical value (or make the difference explicit per environment) and remove the stale declaration.`,
        docsPath: DOC('ENV006'),
      });
    }

    // ENV007 — declared empty in a live env file but actually used.
    const emptyLive = decls.find(
      (d) => d.valueEmpty && (d.source === 'env' || d.source === 'env-local'),
    );
    if (used && emptyLive) {
      findings.push({
        id: 'ENV007',
        severity: 'warning',
        title: `${row.name} is empty in ${emptyLive.file} but used in code`,
        detail: `${row.name} resolves to the empty string at runtime (${row.usageFiles.join(', ')}). That usually 500s in production instead of failing at boot.`,
        file: emptyLive.file,
        line: emptyLive.line,
        fix: `Set a real value locally or fail fast with an env schema (envledger codegen --zod).`,
        docsPath: DOC('ENV007'),
      });
    }
  }

  // ENV008 — repo has env surface but no .env.example at all.
  if (!hasExampleFile && (matrix.some((r) => r.used) || declarations.length > 0)) {
    findings.push({
      id: 'ENV008',
      severity: 'info',
      title: 'No .env.example found',
      detail: 'Contributors have nothing to copy to boot the project. .env.example is the cheapest onboarding doc you will ever ship.',
      fix: 'Create .env.example listing every required variable with placeholder values.',
      docsPath: DOC('ENV008'),
    });
  }

  findings.sort((a, b) => a.id.localeCompare(b.id) || (a.title || '').localeCompare(b.title || ''));
  return findings;
}

function sourceList(sources: Record<EnvSource, boolean>): string {
  return Object.entries(sources)
    .filter(([, v]) => v)
    .map(([k]) => k)
    .join(', ');
}
