import parser from 'cron-parser';

/** Fixed deterministic window: Monday 2025-01-06 00:00 UTC → +7 days. */
const WINDOW_START = Date.UTC(2025, 0, 6);
const WINDOW_MINUTES = 7 * 24 * 60;

/**
 * Expand a cron pattern into the set of epoch-minutes it fires within the
 * fixed 7-day UTC window. Deterministic: same pattern → same set, always.
 */
export function expandCronMinutes(pattern: string): { minutes: Set<number>; firstFire: string | null } {
  const minutes = new Set<number>();
  let firstFire: string | null = null;
  try {
    const interval = parser.parseExpression(pattern, {
      currentDate: new Date(WINDOW_START),
    });
    let next = interval.next();
    while (next.getTime() < WINDOW_START + WINDOW_MINUTES * 60_000) {
      const minute = Math.floor(next.getTime() / 60_000);
      if (firstFire === null) firstFire = next.toISOString();
      minutes.add(minute);
      next = interval.next();
    }
  } catch {
    // invalid pattern → empty set (caller treats as non-overlapping)
  }
  return { minutes, firstFire };
}

export interface CronOverlap {
  patternA: string;
  patternB: string;
  overlapCount: number;
  firstOverlap: string | null;
}

/** Pairwise overlap detection over the fixed window. */
export function findCronOverlaps(patterns: string[]): CronOverlap[] {
  const expansions = patterns.map((p) => ({ pattern: p, ...expandCronMinutes(p) }));
  const overlaps: CronOverlap[] = [];
  for (let i = 0; i < expansions.length; i++) {
    for (let j = i + 1; j < expansions.length; j++) {
      const a = expansions[i]!;
      const b = expansions[j]!;
      let first: number | null = null;
      let count = 0;
      for (const m of a.minutes) {
        if (b.minutes.has(m)) {
          count += 1;
          if (first === null) first = m;
        }
      }
      if (count > 0) {
        overlaps.push({
          patternA: a.pattern,
          patternB: b.pattern,
          overlapCount: count,
          firstOverlap: new Date(first! * 60_000).toISOString(),
        });
      }
    }
  }
  return overlaps;
}
