import { Node, SourceFile } from 'ts-morph';

/**
 * Resolve a name argument to a string: direct literal, or a same-file
 * `const NAME = 'literal'` alias. Returns undefined when unresolvable.
 */
export function resolveName(node: Node | undefined, sourceFile: SourceFile): string | undefined {
  if (!node) return undefined;
  if (Node.isStringLiteral(node)) return node.getLiteralText();
  if (Node.isIdentifier(node)) {
    const name = node.getText();
    const decl = sourceFile.getVariableDeclaration(name);
    if (decl) {
      const init = decl.getInitializer();
      if (init && Node.isStringLiteral(init)) return init.getLiteralText();
    }
  }
  if (Node.isPropertyAccessExpression(node)) {
    // e.g. QUEUE_NAMES.email — resolve deep is out of scope for MVP
    return undefined;
  }
  return undefined;
}

/** Resolve an object-literal-or-identifier to an object literal node (1 level). */
export function resolveObjectLiteral(
  node: Node | undefined,
  sourceFile: SourceFile,
): ReturnType<SourceFile['getVariableDeclaration']> extends never ? never : Node | undefined {
  if (!node) return undefined;
  if (Node.isObjectLiteralExpression(node)) return node;
  if (Node.isIdentifier(node)) {
    const decl = sourceFile.getVariableDeclaration(node.getText());
    const init = decl?.getInitializer();
    if (init && Node.isObjectLiteralExpression(init)) return init;
  }
  return undefined;
}

export function objectProp(obj: Node | undefined, name: string): Node | undefined {
  if (!obj || !Node.isObjectLiteralExpression(obj)) return undefined;
  const prop = obj.getProperty(name);
  if (!prop || !Node.isPropertyAssignment(prop)) return undefined;
  return prop.getInitializer();
}

export function hasProp(obj: Node | undefined, name: string): boolean {
  if (!obj || !Node.isObjectLiteralExpression(obj)) return false;
  return obj.getProperty(name) !== undefined;
}

/** Levenshtein distance for typo detection. */
export function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0]!;
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j]!;
      dp[j] = Math.min(dp[j]! + 1, dp[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = temp;
    }
  }
  return dp[n]!;
}
