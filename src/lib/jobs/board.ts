import type { AuditStage, Role } from "@/generated/prisma/enums";
import { STAGES } from "@/lib/jobs/stages";
import { isManagerRole, isOperationalRole } from "@/lib/roles";
import type { Tone } from "@/lib/status-tones";

export type BoardColumnKey = AuditStage | "NOT_STARTED";

export const BOARD_COLUMNS: readonly BoardColumnKey[] = ["NOT_STARTED", ...STAGES];

// WORKFLOW.md §20 Jobs Board: one column per audit stage, plus jobs not yet
// started. Cards in a column are stalest first. There is no drag-and-drop:
// stages only move through the job page, so the stage gate (§7) applies.
export function boardColumns<T extends { stage: AuditStage | null; lastActivity: Date }>(
  jobs: readonly T[],
): Map<BoardColumnKey, T[]> {
  const columns = new Map<BoardColumnKey, T[]>(BOARD_COLUMNS.map((key) => [key, []]));
  // The old Finalisation stage has no column of its own; such a job shows under Despatch rather than crashing the board.
  for (const job of jobs) (columns.get(job.stage ?? "NOT_STARTED") ?? columns.get("DESPATCH")!).push(job);
  for (const cards of columns.values()) cards.sort((a, b) => a.lastActivity.getTime() - b.lastActivity.getTime());
  return columns;
}

// ---- Queues and filters (Phase 2, Section 2) ----

export type BoardView = "mine" | "portfolio" | "review" | "docs" | "stuck" | "signoff" | "firm";

export const BOARD_VIEW_LABELS: Record<BoardView, string> = {
  mine: "My Assigned Jobs",
  portfolio: "My Portfolio",
  review: "Needs My Review",
  docs: "Docs Received (Unassigned)",
  stuck: "Stuck > 14d",
  signoff: "Awaiting Partner Sign-Off",
  firm: "All Firm Jobs",
};

// Partners call the firm-wide view their Full Firm Portfolio.
export function boardViewLabel(view: BoardView, role: Role): string {
  return view === "firm" && role === "PARTNER" ? "Full Firm Portfolio" : BOARD_VIEW_LABELS[view];
}

// Which views a role may pick between, the first being its default. Everyone can
// switch to the whole firm's jobs, read-only unless they are on the client.
export function boardViewsFor(role: Role): BoardView[] {
  if (isOperationalRole(role)) return ["mine", "firm"];
  if (isManagerRole(role)) return ["portfolio", "review", "docs", "stuck", "firm"];
  if (role === "PARTNER") return ["signoff", "firm"];
  return ["firm"];
}

export function parseBoardView(role: Role, raw: string | undefined): BoardView {
  const allowed = boardViewsFor(role);
  return allowed.find((view) => view === raw) ?? allowed[0];
}

export const STUCK_AFTER_DAYS = 14;
// Stages 6 to 8 wait on the Partner.
const SIGN_OFF_STAGES: readonly AuditStage[] = ["PARTNER_REVIEW", "CLEAR_REVIEW", "FINAL_REVIEW"];

export type BoardJob = {
  stage: AuditStage | null;
  year: number;
  daysInStage: number;
  client: { managerId: string | null; seniorId: string | null; assignedCount: number };
};

// Whether a job belongs in a view. Visibility (whose clients) is decided by the query.
export function inBoardView(view: BoardView, job: BoardJob): boolean {
  switch (view) {
    case "review":
      return job.stage === "MANAGER_REVIEW";
    case "docs":
      return job.stage === "DOCUMENTS_RECEIVED" && !job.client.seniorId && job.client.assignedCount === 0;
    case "stuck":
      return job.daysInStage > STUCK_AFTER_DAYS;
    case "signoff":
      return job.stage !== null && SIGN_OFF_STAGES.includes(job.stage);
    default:
      return true;
  }
}

export type BoardFilters = { managerId?: string; year?: number };

export function matchesBoardFilters(job: BoardJob, filters: BoardFilters): boolean {
  if (filters.managerId && job.client.managerId !== filters.managerId) return false;
  if (filters.year && job.year !== filters.year) return false;
  return true;
}

// Days-in-stage badge: calm for a week, gold up to two weeks, then alert.
export function daysInStageTone(days: number): Tone {
  if (days > STUCK_AFTER_DAYS) return "alert";
  return days > 7 ? "gold" : "cobalt";
}

export function parseBoardFilters(raw: { managerId?: string | string[]; year?: string | string[] }): BoardFilters {
  const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
  const year = Number(one(raw.year));
  return {
    managerId: one(raw.managerId)?.trim().slice(0, 40) || undefined,
    year: Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : undefined,
  };
}
