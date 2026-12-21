import { cache } from "react";
import { db } from "@/lib/db";

// "FY 2026" is the usual name of an audit job. When a company has two audit jobs in one calendar year (a short period
// after a change of year end), the year alone cannot tell them apart, so those two show their exact year end:
// "FY 2026 (year end 30/06/2026)". Every other job keeps the short name.
export const ambiguousYears = cache(async (): Promise<Set<string>> => {
  const rows = await db.auditJob.groupBy({ by: ["clientId", "year"], having: { id: { _count: { gt: 1 } } } });
  return new Set(rows.map((row) => `${row.clientId}|${row.year}`));
});

export function fyLabel(job: { clientId: string; year: number; period?: { endsOn: Date } | null }, ambiguous: ReadonlySet<string>): string {
  if (!ambiguous.has(`${job.clientId}|${job.year}`) || !job.period) return `FY ${job.year}`;
  return `FY ${job.year} (year end ${job.period.endsOn.toISOString().slice(0, 10).split("-").reverse().join("/")})`;
}

// The same name for one job, read inside a transaction (for audit log text).
export async function jobFyLabel(tx: Pick<typeof db, "auditJob">, jobId: string): Promise<string> {
  const job = await tx.auditJob.findUnique({ where: { id: jobId }, select: { clientId: true, year: true, period: { select: { endsOn: true } } } });
  if (!job) return "FY";
  const same = await tx.auditJob.count({ where: { clientId: job.clientId, year: job.year } });
  return fyLabel(job, same > 1 ? new Set([`${job.clientId}|${job.year}`]) : new Set());
}

// A notification or log line that names the job by "FY 2026" says which period it means when the company has two audits that year.
export async function withFyLabel(tx: Pick<typeof db, "auditJob">, job: { id: string; year: number }, message: string): Promise<string> {
  if (!message.includes(`FY ${job.year}`)) return message;
  const label = await jobFyLabel(tx, job.id);
  return label === `FY ${job.year}` ? message : message.split(`FY ${job.year}`).join(label);
}
