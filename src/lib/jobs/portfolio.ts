import type { AuditStage } from "@/generated/prisma/enums";
import { STUCK_AFTER_DAYS } from "@/lib/jobs/board";

// How one audit job counts in a Manager's portfolio. "Stuck" is the same rule the Portfolio monitor uses.
export const PORTFOLIO_SHOW = ["open", "notStarted", "overdue", "verify", "preAuditLate", "stuck", "backlog"] as const;
export type PortfolioShow = (typeof PORTFOLIO_SHOW)[number];
export const PORTFOLIO_LABELS: Record<PortfolioShow, string> = {
  open: "Open",
  notStarted: "Not started",
  stuck: `Stuck over ${STUCK_AFTER_DAYS} days`,
  overdue: "Overdue (statutory)",
  verify: "Lodgement to verify",
  preAuditLate: "Pre-Audit late",
  backlog: "Backlog",
};
export const parseShow = (value: unknown): PortfolioShow | undefined => PORTFOLIO_SHOW.find((key) => key === value);

const BEFORE_FIELDWORK: readonly (AuditStage | null)[] = [null, "DOCUMENTS_RECEIVED", "PRE_AUDIT"];

export function portfolioFlags(job: { stage: AuditStage | null; daysInStage: number; preAuditDeadline: Date | null; year: number; lodgement?: "overdue" | "verify" | null }, backlog: readonly number[], today: Date): Record<PortfolioShow, boolean> {
  const open = job.stage !== "DESPATCH";
  return {
    open,
    notStarted: open && job.stage === null,
    stuck: open && job.daysInStage > STUCK_AFTER_DAYS,
    // Counted for completed audits too: finishing the audit does not lodge the accounts.
    overdue: job.lodgement === "overdue",
    verify: job.lodgement === "verify",
    preAuditLate: open && job.preAuditDeadline !== null && job.preAuditDeadline < today && BEFORE_FIELDWORK.includes(job.stage),
    backlog: open && backlog.includes(job.year),
  };
}
