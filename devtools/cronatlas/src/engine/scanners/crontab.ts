import { readFileSync } from "node:fs";
import { basename } from "node:path";
import type { ExtractedSchedule } from "./code";
import type { WalkFile } from "../walk";

/** Any file named `crontab` or `*.cron` is treated as a crontab. */
export function isCrontabFile(rel: string): boolean {
  const name = basename(rel);
  return name === "crontab" || name.endsWith(".cron");
}

const ENV_LINE_RE = /^[A-Za-z_][A-Za-z0-9_]*\s*=/;

/**
 * Parse a crontab: each non-comment line is `m h dom mon dow command` or
 * `@alias command`. Lines with fewer than 6 whitespace-separated tokens (no
 * command) and environment assignments (SHELL=/bin/bash) are skipped.
 */
export function scanCrontabFile(f: WalkFile): ExtractedSchedule[] {
  if (!isCrontabFile(f.rel)) return [];
  let raw: string;
  try {
    raw = readFileSync(f.abs, "utf8");
  } catch {
    return [];
  }
  const out: ExtractedSchedule[] = [];
  const lines = raw.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (line === "" || line.startsWith("#")) continue;
    if (ENV_LINE_RE.test(line) && !/^\d|^\*/.test(line)) continue;
    const tokens = line.split(/\s+/);
    if (tokens[0].startsWith("@")) {
      out.push({
        expr: tokens[0],
        kind: "crontab",
        line: i + 1,
        hint: commandHint(tokens.slice(1)) ?? basename(f.rel),
      });
      continue;
    }
    if (tokens.length < 6) continue; // 5 fields + at least one command token
    out.push({
      expr: tokens.slice(0, 5).join(" "),
      kind: "crontab",
      line: i + 1,
      hint: commandHint(tokens.slice(5)) ?? basename(f.rel),
    });
  }
  return out;
}

function commandHint(tokens: string[]): string | undefined {
  if (tokens.length === 0) return undefined;
  const base = basename(tokens[0]).replace(/\.[^.]+$/, "");
  return base || undefined;
}
