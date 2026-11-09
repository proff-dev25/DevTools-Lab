/**
 * ErrorAtlas — shared types for the scanning engine.
 * Everything the scanners, rules, reporter, codegen, CLI and server exchange lives here.
 */

export type Severity = "critical" | "high" | "medium" | "low" | "info";

export const SEVERITY_ORDER: readonly Severity[] = ["critical", "high", "medium", "low", "info"] as const;

/** Lower rank = worse severity. Deterministic ordering helper. */
export function severityRank(sev: Severity): number {
  return SEVERITY_ORDER.indexOf(sev);
}

export function isSeverity(v: string): v is Severity {
  return (SEVERITY_ORDER as readonly string[]).includes(v);
}

/** How a throw/usage site was recognized by the scanner. */
export type SiteKind = "constructor" | "factory" | "code-prop";

export interface ThrowSite {
  code: string;
  /** Path relative to the scanned root (posix separators). */
  file: string;
  line: number;
  /** Message captured from the 2nd string arg or a `message:` property, when present. */
  message?: string;
  kind: SiteKind;
}

export type RegistrySource = "json" | "ts-literal";

export interface RegistryEntry {
  code: string;
  message?: string;
  httpStatus?: number;
  severity?: string;
  /** Path relative to the scanned root (posix separators). */
  file: string;
  line: number;
  source: RegistrySource;
}

export interface Finding {
  /** Stable id, e.g. "A001:WALLET_418:src/wallet.ts:9" */
  id: string;
  /** Rule id: A001..A006 */
  code: string;
  severity: Severity;
  title: string;
  message: string;
  fix: string;
  /** The error code this finding is attached to. */
  key?: string;
  file?: string;
  line?: number;
}

/** The three naming conventions compared for rule A005. */
export type NamingConvention = "SCREAMING_SNAKE" | "camelCase" | "kebab-case";

/**
 * Registry row status — the drift chip shown in the registry view:
 * unregistered / dead / duplicate-messages-drift, the worst attached
 * finding's severity, or "pass" for clean rows.
 */
export type RegistryStatus = "pass" | "unregistered" | "dead" | "drift" | Severity;

export interface RegistryRow {
  code: string;
  registered: boolean;
  message?: string;
  httpStatus?: number;
  severity?: string;
  /** Sorted "file:line" locations where the code is thrown/used. */
  usedIn: string[];
  registeredIn?: { file: string; line: number; source: RegistrySource };
  status: RegistryStatus;
  /** ids of findings attached to this code */
  findings: string[];
}

export interface ErrorAtlasReport {
  meta: {
    tool: "erroratlas";
    version: string;
    generatedAt: string;
    dir: string;
    filesScanned: number;
  };
  registry: RegistryRow[];
  findings: Finding[];
  stats: {
    total: number;
    bySeverity: { critical: number; high: number; medium: number; low: number; info: number };
    byCode: Record<string, number>;
    codes: {
      total: number;
      registered: number;
      unregistered: number;
      dead: number;
      drifted: number;
    };
  };
}
