import type { EnvDeclaration, EnvSource, EnvUsage, MatrixRow } from './types.js';
import { guessType, isSecretName } from './classify.js';

export const ALL_SOURCES: EnvSource[] = [
  'env',
  'env-local',
  'env-example',
  'compose',
  'dockerfile',
  'workflows',
];

/** Join usages + declarations into one deterministic drift-matrix row per variable. */
export function buildMatrix(
  usages: EnvUsage[],
  declarations: EnvDeclaration[],
): MatrixRow[] {
  const names = [...new Set([...usages.map((u) => u.name), ...declarations.map((d) => d.name)])];
  names.sort((a, b) => a.localeCompare(b));

  return names.map((name) => {
    const us = usages.filter((u) => u.name === name);
    const ds = declarations.filter((d) => d.name === name);
    const sources = Object.fromEntries(
      ALL_SOURCES.map((s) => [s, ds.some((d) => d.source === s)]),
    ) as Record<EnvSource, boolean>;

    return {
      name,
      used: us.length > 0,
      usageCount: us.length,
      usageFiles: [...new Set(us.map((u) => u.file))],
      sources,
      secret: isSecretName(name),
      typeGuess: guessType(ds, name),
      findingIds: [],
    } satisfies MatrixRow;
  });
}
