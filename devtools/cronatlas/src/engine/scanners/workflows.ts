import { readFileSync } from "node:fs";
import type { ExtractedSchedule } from "./code";
import type { WalkFile } from "../walk";

export function isWorkflowFile(rel: string): boolean {
  return rel.startsWith(".github/workflows/") && /\.ya?ml$/i.test(rel);
}

const SCHEDULE_KEY_RE = /^\s*schedule:\s*$/;
const CRON_ITEM_RE = /^\s*-\s*cron:\s*(['"])(.+?)\1\s*$/;

/**
 * Scan one .github/workflows/*.yml|yaml file for `schedule:` blocks:
 *
 *   schedule:
 *     - cron: "30 5 * * 1,3"
 *
 * Line-based (not YAML-parsed) so we stay dependency-free and can attribute
 * exact line numbers. GitHub Actions cron is always UTC.
 */
export function scanWorkflowFile(f: WalkFile): ExtractedSchedule[] {
  if (!isWorkflowFile(f.rel)) return [];
  let raw: string;
  try {
    raw = readFileSync(f.abs, "utf8");
  } catch {
    return [];
  }
  const out: ExtractedSchedule[] = [];
  const lines = raw.split(/\r?\n/);
  let inSchedule = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (SCHEDULE_KEY_RE.test(line)) {
      inSchedule = true;
      continue;
    }
    if (!inSchedule) continue;
    const m = CRON_ITEM_RE.exec(line);
    if (m) {
      out.push({ expr: m[2].trim(), kind: "workflow", line: i + 1, hint: f.rel });
      continue;
    }
    // any other (non-empty, non-comment) line ends the schedule block
    const t = line.trim();
    if (t !== "" && !t.startsWith("#")) inSchedule = false;
  }
  return out;
}
