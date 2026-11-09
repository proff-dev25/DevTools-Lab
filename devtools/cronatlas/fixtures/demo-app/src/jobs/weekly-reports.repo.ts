/**
 * Demo fixture — second copy of the "0 9 * * 1-5" schedule (C002 duplicate),
 * declared here as a NestJS-style @Cron decorator.
 */

// Local shim so the fixture typechecks without the real @nestjs/schedule package.
function Cron(_expr: string) {
  return (_target: unknown, _context: ClassMethodDecoratorContext): void => undefined;
}

class ReportRepository {
  @Cron("0 9 * * 1-5")
  generateWeeklyReport(): void {
    // weekday morning report generation — same schedule as reminders.service.ts
  }
}

new ReportRepository().generateWeeklyReport();

export {};
