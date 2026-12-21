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
  // `endsOn` is the job's period end when it is linked to a financial period; the year is the fallback.
  jobs: readonly { year: number; endsOn?: string | null; stage: AuditStage | null }[],
  today: string,
): number[] {
  if (!client.fyeDay || !client.fyeMonth) return [];
  const year = Number(today.slice(0, 4));
  const yearEnd = `${year}-${String(client.fyeMonth).padStart(2, "0")}-${String(client.fyeDay).padStart(2, "0")}`;
  const latestPassed = today > yearEnd ? year : year - 1;
  const derivedEnd = `${latestPassed}-${String(client.fyeMonth).padStart(2, "0")}-${String(Math.min(client.fyeDay, new Date(Date.UTC(latestPassed, client.fyeMonth, 0)).getUTCDate())).padStart(2, "0")}`;
  // A period that ended after the one today's year end gives (a short period before a change of year end) counts as the latest too.
  const latestPassedEnd = jobs.reduce((max, job) => (job.endsOn && job.endsOn <= today && job.endsOn > max ? job.endsOn : max), derivedEnd);
  return jobs
    .filter((job) => (job.endsOn ? job.endsOn < latestPassedEnd : job.year < latestPassed) && (job.stage === null || AUDITING.has(job.stage)))
    .map((job) => job.year)
    .sort((a, b) => a - b);
}
