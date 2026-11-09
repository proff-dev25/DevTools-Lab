import { join } from 'node:path';
import { Project, Node, SyntaxKind } from 'ts-morph';
import type { EnvUsage } from '../types.js';

const IGNORED_SEGMENTS = ['node_modules', '/dist/', '/.next/', '/build/', '/coverage/', '/.git/'];

function shouldIgnore(filePath: string): boolean {
  return IGNORED_SEGMENTS.some((seg) => filePath.includes(seg));
}

/**
 * Statically find every env-var usage in a directory:
 *   process.env.NAME, process.env['NAME'], import.meta.env.NAME
 * Pure & deterministic: results sorted by (file, line, name).
 */
export function scanUsages(rootDir: string): { usages: EnvUsage[]; filesScanned: number } {
  const project = new Project({ useInMemoryFileSystem: false, skipAddingFilesFromTsConfig: true });
  const globs = [
    join(rootDir, '**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}'),
    `!${join(rootDir, '**/node_modules/**')}`,
    `!${join(rootDir, '**/dist/**')}`,
    `!${join(rootDir, '**/.next/**')}`,
    `!${join(rootDir, '**/build/**')}`,
    `!${join(rootDir, '**/coverage/**')}`,
  ];
  project.addSourceFilesAtPaths(globs);

  const usages: EnvUsage[] = [];
  let filesScanned = 0;

  for (const source of project.getSourceFiles()) {
    const filePath = source.getFilePath();
    if (shouldIgnore(filePath)) continue;
    filesScanned++;
    const relFile = relative(rootDir, filePath);

    // process.env.NAME / process.env['NAME']
    for (const access of source.getDescendantsOfKind(SyntaxKind.PropertyAccessExpression)) {
      if (!Node.isPropertyAccessExpression(access)) continue;
      const baseText = access.getExpression().getText().replace(/\s+/g, '');
      const nameNode = access.getNameNode();
      if (baseText === 'process.env' && Node.isIdentifier(nameNode)) {
        usages.push({
          name: nameNode.getText(),
          file: relFile,
          line: source.getLineAndColumnAtPos(access.getStart()).line,
          kind: 'process',
        });
      }
      // import.meta.env.NAME  → this node's own text is `import.meta.env.NAME`,
      // and its expression text is `import.meta.env`.
      if (baseText === 'import.meta.env' && Node.isIdentifier(nameNode)) {
        usages.push({
          name: nameNode.getText(),
          file: relFile,
          line: source.getLineAndColumnAtPos(access.getStart()).line,
          kind: 'importmeta',
        });
      }
    }

    // process.env['NAME']
    for (const access of source.getDescendantsOfKind(SyntaxKind.ElementAccessExpression)) {
      const baseText = access.getExpression().getText().replace(/\s+/g, '');
      if (baseText !== 'process.env') continue;
      const arg = access.getArgumentExpression();
      if (arg && Node.isStringLiteral(arg)) {
        usages.push({
          name: arg.getLiteralText(),
          file: relFile,
          line: source.getLineAndColumnAtPos(access.getStart()).line,
          kind: 'process',
        });
      }
    }
  }

  usages.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.name.localeCompare(b.name));
  return { usages, filesScanned };
}

function relative(rootDir: string, filePath: string): string {
  const norm = filePath.replace(/\\/g, '/');
  const root = rootDir.replace(/\\/g, '/').replace(/\/+$/, '');
  return norm.startsWith(root + '/') ? norm.slice(root.length + 1) : norm;
}
