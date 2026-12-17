import type { AuditStage } from "@/generated/prisma/enums";

// Stages at which the accounts are still being audited.
const AUDITING: ReadonlySet<AuditStage> = new Set([
  "DOCUMENTS_RECEIVED",
  "PRE_AUDIT",
  "READY",
  "IN_PROGRESS",
  "MANAGER_REVIEW",
  "PARTNER_REVIEW",
  "CLEAR_REVIEW",
  "FINAL_REVIEW",
  "FINALISATION",
]);

// The financial years still being audited that are older than the latest year end already passed.
// `today` is YYYY-MM-DD.
export function backlogYears(
  client: { fyeDay: number | null; fyeMonth: number | null },
  jobs: readonly { year: number; stage: AuditStage | null }[],
  today: string,
): number[] {
  if (!client.fyeDay || !client.fyeMonth) return [];
  const year = Number(today.slice(0, 4));
  const yearEnd = `${year}-${String(client.fyeMonth).padStart(2, "0")}-${String(client.fyeDay).padStart(2, "0")}`;
  const latestPassed = today > yearEnd ? year : year - 1;
  return jobs
    .filter((job) => job.year < latestPassed && (job.stage === null || AUDITING.has(job.stage)))
    .map((job) => job.year)
    .sort((a, b) => a - b);
}
