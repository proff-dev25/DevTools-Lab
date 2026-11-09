import { join } from 'node:path';
import { Node, Project, SyntaxKind } from 'ts-morph';
import { rb005AuditMissingGuard } from '../rules.js';
import type { AuditResult, AuditRoute, Finding } from '../types.js';

const GUARD_SIGNALS: Array<{ name: string; re: RegExp }> = [
  { name: 'idempotency-key', re: /idempotency-key/i },
  { name: 'if-match', re: /if-match/i },
  { name: 'etag', re: /etag/i },
  { name: 'if-none-match', re: /if-none-match/i },
  { name: 'upsert / ON CONFLICT', re: /on\s+conflict|insert\s+or\s+replace|insert\s+ignore|upsert/i },
  { name: 'transaction', re: /\$transaction|withTransaction|START TRANSACTION/i },
  { name: 'row lock', re: /for\s+update/i },
  { name: 'advisory lock', re: /advisory|redlock|pg_advisory/i },
  { name: 'optimistic version', re: /version/i },
];

/**
 * Audit a repo for mutating endpoints lacking concurrency guards.
 * Detects Express-style (app.post/put/patch/delete) and Nest-style (@Post/@Put/@Patch/@Delete).
 */
export function auditRepo(rootDir: string): { result: AuditResult; findings: Finding[] } {
  const project = new Project({ skipAddingFilesFromTsConfig: true });
  project.addSourceFilesAtPaths([
    join(rootDir, '**/*.{ts,js}'),
    `!${join(rootDir, '**/node_modules/**')}`,
    `!${join(rootDir, '**/dist/**')}`,
    `!${join(rootDir, '**/.next/**')}`,
    `!${join(rootDir, '**/build/**')}`,
  ]);

  const routes: AuditRoute[] = [];
  const findings: Finding[] = [];
  let id = 0;

  for (const sf of project.getSourceFiles()) {
    const filePath = sf.getFilePath();
    if (filePath.includes('node_modules') || filePath.includes('/dist/')) continue;
    const rel = relPath(rootDir, filePath);

    // Express-style registrations
    for (const call of sf.getDescendantsOfKind(SyntaxKind.CallExpression)) {
      const expr = call.getExpression();
      if (!Node.isPropertyAccessExpression(expr)) continue;
      const method = expr.getName().toLowerCase();
      if (!['post', 'put', 'patch', 'delete'].includes(method)) continue;
      const base = expr.getExpression().getText();
      if (!/^(app|router|server|api)$/.test(base)) continue;
      const routeArg = call.getArguments()[0];
      if (!routeArg || !Node.isStringLiteral(routeArg)) continue;
      const route = routeArg.getLiteralText();

      // Handler source: inline function second arg, or referenced local identifier
      const handlerArg = call.getArguments()[1];
      let handlerText = '';
      let line = sf.getLineAndColumnAtPos(call.getStart()).line;
      if (handlerArg) {
        if (Node.isFunctionExpression(handlerArg) || Node.isArrowFunction(handlerArg)) {
          handlerText = handlerArg.getText();
        } else if (Node.isIdentifier(handlerArg)) {
          const name = handlerArg.getText();
          const fn = sf.getFunction(name) ?? sf.getVariableDeclaration(name);
          if (fn) {
            handlerText = fn.getText();
            line = sf.getLineAndColumnAtPos(fn.getStart()).line;
          }
        }
      }
      const signals = GUARD_SIGNALS.filter((s) => s.re.test(handlerText)).map((s) => s.name);
      const optimisticOnly = signals.length === 1 && signals[0] === 'optimistic version' && !/\bwhere\b/i.test(handlerText);
      const guarded = signals.length > 0 && !optimisticOnly;
      id += 1;
      const routeInfo: AuditRoute = {
        id: `route-${id}`,
        method: method.toUpperCase(),
        route,
        file: rel,
        line,
        guarded,
        signals,
      };
      routes.push(routeInfo);
      if (!guarded) {
        findings.push(rb005AuditMissingGuard(routeInfo.method, route, rel, line));
      }
    }

    // Nest-style decorators @Post()/@Put()/@Patch()/@Delete()
    for (const deco of sf.getDescendantsOfKind(SyntaxKind.Decorator)) {
      const text = deco.getExpression().getText();
      const m = /^@(Post|Put|Patch|Delete)\s*\(\s*(['"])([^'"]+)\2\s*\)?$/.exec(text);
      if (!m) continue;
      const method = m[1]!.toUpperCase();
      const route = m[3]!;
      // The handler body = enclosing method
      const methodDecl = deco.getParent()?.getParent();
      const handlerText = methodDecl && Node.isMethodDeclaration(methodDecl) ? methodDecl.getBody()?.getText() ?? '' : '';
      const line = sf.getLineAndColumnAtPos(deco.getStart()).line;
      const signals = GUARD_SIGNALS.filter((s) => s.re.test(handlerText)).map((s) => s.name);
      const guarded = signals.length > 0;
      id += 1;
      const routeInfo: AuditRoute = {
        id: `route-${id}`,
        method,
        route,
        file: rel,
        line,
        guarded,
        signals,
      };
      routes.push(routeInfo);
      if (!guarded) {
        findings.push(rb005AuditMissingGuard(routeInfo.method, route, rel, line));
      }
    }
  }

  return {
    result: { routesScanned: routes.length, routes },
    findings,
  };
}

function relPath(rootDir: string, filePath: string): string {
  const norm = filePath.replace(/\\/g, '/');
  const root = rootDir.replace(/\\/g, '/').replace(/\/+$/, '');
  return norm.startsWith(root + '/') ? norm.slice(root.length + 1) : norm;
}
