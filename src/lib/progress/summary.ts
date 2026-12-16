import type { AuditStage } from "@/generated/prisma/enums";
import { MANAGER_ALERT_DAYS } from "@/lib/checkin/activity";

// WORKFLOW.md §4: the Manager works stages 5 and 8, and may approve the pre-audit (stage 2).
export const MANAGER_STAGES: readonly AuditStage[] = ["PRE_AUDIT", "MANAGER_REVIEW", "FINAL_REVIEW"];

// WORKFLOW.md §4: the Partner approves the pre-audit (stage 2) and works stage 6.
export const PARTNER_STAGES: readonly AuditStage[] = ["PRE_AUDIT", "PARTNER_REVIEW"];

// The stages a leader acts on: a Manager's 5 and 8, or a Partner's 2 and 6.
export const waitingStagesFor = (role: string): readonly AuditStage[] =>
  role === "PARTNER" ? PARTNER_STAGES : MANAGER_STAGES;

export type ProgressRow = { stage: AuditStage | null; days: number };

export type ProgressSummary = {
  total: number;
  byStage: Map<AuditStage | null, number>;
  waitingOnYou: number;
  stale: number;
};

export function summarise(
  rows: readonly ProgressRow[],
  waitingStages: readonly AuditStage[] = MANAGER_STAGES,
): ProgressSummary {
  const byStage = new Map<AuditStage | null, number>();
  let waitingOnYou = 0;
  let stale = 0;
  for (const row of rows) {
    byStage.set(row.stage, (byStage.get(row.stage) ?? 0) + 1);
    if (row.stage && waitingStages.includes(row.stage)) waitingOnYou++;
    if (row.days >= MANAGER_ALERT_DAYS) stale++;
  }
  return { total: rows.length, byStage, waitingOnYou, stale };
}
