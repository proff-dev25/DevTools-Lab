import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { parse as parseYaml } from 'yaml';
import type { EnvDeclaration, EnvSource } from '../types.js';

const DOTENV_FILES: Array<{ file: string; source: EnvSource }> = [
  { file: '.env', source: 'env' },
  { file: '.env.local', source: 'env-local' },
  { file: '.env.development', source: 'env' },
  { file: '.env.production', source: 'env' },
  { file: '.env.example', source: 'env-example' },
];

const COMPOSE_FILES = ['docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml'];
const PLACEHOLDER_VALUE = /^(<[^>]*>|\$\{.*\}|your[-_].*|changeme|xxx+|example)$/i;
const KEY_RE = /^[A-Za-z_][A-Za-z0-9_.]*$/;

/** Parse `.env*`, docker-compose, Dockerfile and GitHub Actions workflow declarations. */
export function scanDeclarations(rootDir: string): EnvDeclaration[] {
  const declarations: EnvDeclaration[] = [];

  for (const { file, source } of DOTENV_FILES) {
    const path = join(rootDir, file);
    if (!existsSync(path)) continue;
    declarations.push(...parseDotenv(path, file, source));
  }

  for (const file of COMPOSE_FILES) {
    const path = join(rootDir, file);
    if (!existsSync(path)) continue;
    declarations.push(...parseCompose(path, file));
  }

  const dockerfiles = ['Dockerfile', ...readdirSafe(rootDir).filter((f) => f.startsWith('Dockerfile.'))];
  for (const file of dockerfiles) {
    const path = join(rootDir, file);
    if (!existsSync(path)) continue;
    declarations.push(...parseDockerfile(path, file));
  }

  const wfDir = join(rootDir, '.github', 'workflows');
  if (existsSync(wfDir)) {
    for (const file of readdirSync(wfDir)) {
      if (!file.endsWith('.yml') && !file.endsWith('.yaml')) continue;
      declarations.push(...parseWorkflow(join(wfDir, file), `.github/workflows/${file}`));
    }
  }

  declarations.sort(
    (a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.name.localeCompare(b.name),
  );
  return declarations;
}

function readdirSafe(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

function parseDotenv(path: string, relFile: string, source: EnvSource): EnvDeclaration[] {
  const out: EnvDeclaration[] = [];
  const lines = readFileSync(path, 'utf8').split(/\r?\n/);
  lines.forEach((raw, idx) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const withoutExport = line.startsWith('export ') ? line.slice(7).trim() : line;
    const eq = withoutExport.indexOf('=');
    if (eq <= 0) return;
    const name = withoutExport.slice(0, eq).trim();
    if (!KEY_RE.test(name)) return;
    let value = withoutExport.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out.push({
      name,
      source,
      file: relFile,
      line: idx + 1,
      valueEmpty: value.length === 0,
      rawValue: value.length === 0 ? null : value,
    });
  });
  return out;
}

function parseCompose(path: string, relFile: string): EnvDeclaration[] {
  const out: EnvDeclaration[] = [];
  let doc: unknown;
  try {
    doc = parseYaml(readFileSync(path, 'utf8'));
  } catch {
    return out;
  }
  if (!doc || typeof doc !== 'object') return out;
  const services = (doc as Record<string, unknown>)['services'];
  if (!services || typeof services !== 'object') return out;

  let line = 1;
  for (const [svc, def] of Object.entries(services as Record<string, unknown>)) {
    if (!def || typeof def !== 'object') continue;
    const env = (def as Record<string, unknown>)['environment'];
    if (Array.isArray(env)) {
      for (const entry of env) {
        if (typeof entry !== 'string') continue;
        const eq = entry.indexOf('=');
        const name = eq > 0 ? entry.slice(0, eq).trim() : entry.trim();
        const value = eq > 0 ? entry.slice(eq + 1).trim() : '';
        if (!KEY_RE.test(name)) continue;
        out.push({
          name,
          source: 'compose',
          file: `${relFile}#services.${svc}`,
          line: line++,
          valueEmpty: value.length === 0,
          rawValue: value.length === 0 ? null : value,
        });
      }
    } else if (env && typeof env === 'object') {
      for (const [name, value] of Object.entries(env as Record<string, unknown>)) {
        if (!KEY_RE.test(name)) continue;
        const raw = value === null || value === undefined ? '' : String(value);
        out.push({
          name,
          source: 'compose',
          file: `${relFile}#services.${svc}`,
          line: line++,
          valueEmpty: raw.trim().length === 0,
          rawValue: raw.trim().length === 0 ? null : raw.trim(),
        });
      }
    }
  }
  return out;
}

function parseDockerfile(path: string, relFile: string): EnvDeclaration[] {
  const out: EnvDeclaration[] = [];
  const lines = readFileSync(path, 'utf8').split(/\r?\n/);
  lines.forEach((raw, idx) => {
    const line = raw.trim();
    if (line.startsWith('#')) return;
    const envMatch = /^(?:ENV|ARG)\s+(.+)$/.exec(line);
    if (!envMatch) return;
    const isArg = line.startsWith('ARG');
    const rest = envMatch[1]!.trim();

    // Multi-var form: ENV A=1 B=2
    const tokens = rest.split(/\s+/);
    if (rest.includes('=')) {
      for (const token of tokens) {
        const eq = token.indexOf('=');
        if (eq <= 0) continue;
        const name = token.slice(0, eq);
        const value = token.slice(eq + 1).replace(/^["']|["']$/g, '');
        if (!KEY_RE.test(name)) continue;
        out.push({
          name,
          source: 'dockerfile',
          file: relFile,
          line: idx + 1,
          valueEmpty: value.length === 0,
          rawValue: value.length === 0 ? null : value,
        });
      }
      return;
    }
    // Split form: ENV KEY value
    const name = tokens[0] ?? '';
    if (!KEY_RE.test(name)) return;
    const value = isArg ? '' : tokens.slice(1).join(' ');
    out.push({
      name,
      source: 'dockerfile',
      file: relFile,
      line: idx + 1,
      valueEmpty: value.length === 0,
      rawValue: value.length === 0 ? null : value,
    });
  });
  return out;
}

function parseWorkflow(path: string, relFile: string): EnvDeclaration[] {
  const out: EnvDeclaration[] = [];
  let doc: unknown;
  try {
    doc = parseYaml(readFileSync(path, 'utf8'));
  } catch {
    return out;
  }
  if (!doc || typeof doc !== 'object') return out;

  let line = 1;
  const collect = (env: unknown, where: string) => {
    if (!env || typeof env !== 'object') return;
    for (const [name, value] of Object.entries(env as Record<string, unknown>)) {
      if (!KEY_RE.test(name)) continue;
      const raw = value === null || value === undefined ? '' : String(value).trim();
      out.push({
        name,
        source: 'workflows',
        file: `${relFile}#${where}`,
        line: line++,
        valueEmpty: raw.length === 0,
        rawValue: raw.length === 0 ? null : raw,
      });
    }
  };

  const docObj = doc as Record<string, unknown>;
  collect(docObj['env'], 'env');
  const jobs = docObj['jobs'];
  if (jobs && typeof jobs === 'object') {
    for (const [jobId, job] of Object.entries(jobs as Record<string, unknown>)) {
      if (!job || typeof job !== 'object') continue;
      const jobObj = job as Record<string, unknown>;
      collect(jobObj['env'], `jobs.${jobId}.env`);
      const steps = jobObj['steps'];
      if (Array.isArray(steps)) {
        steps.forEach((step, i) => {
          if (!step || typeof step !== 'object') return;
          collect((step as Record<string, unknown>)['env'], `jobs.${jobId}.steps[${i}].env`);
        });
      }
    }
  }
  return out;
}

export { PLACEHOLDER_VALUE, basename };
