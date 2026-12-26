import type { Deadline } from "@/lib/dashboard/summary";
import type { WaitingItem } from "@/lib/home/waiting";

export type OverBudgetRef = { id: string; clientName: string; fy: string };
export type ChecklistRow = { key: string; title: string; detail: string; href: string; action: string };
export type ChecklistQueue = { id: string; title: string; rows: ChecklistRow[] };

const day = (date: Date) => date.toISOString().slice(0, 10).split("-").reverse().join("/");
const waited = (days: number) => (days === 0 ? "since today" : `${days} day${days === 1 ? "" : "s"}`);

const waitingRow = (item: WaitingItem, today: Date): ChecklistRow => {
  const late = item.due && item.due < today ? ` · deadline ${day(item.due)} passed` : item.due ? ` · due ${day(item.due)}` : "";
  return {
    key: item.key,
    title: item.clientName,
    detail: `${item.what}${item.periodEnd ? ` · year end ${day(item.periodEnd)}` : ""} · waiting ${waited(item.days)}${late}`,
    href: item.queue === "preaudit" ? `${item.href}?s=review` : item.href,
    action: item.queue === "preaudit" ? "Review and approve" : item.queue === "review" ? "Clear review" : "Open",
  };
};

// The Partner's Home, one decision at a time, in the order to settle them. Built only from facts the system already holds,
// so a line disappears once the action has really been saved.
export function partnerQueues(input: { today: Date; waiting: readonly WaitingItem[]; overdue: readonly Deadline[]; overBudget: readonly OverBudgetRef[] }): ChecklistQueue[] {
  const of = (queue: WaitingItem["queue"]) => input.waiting.filter((item) => item.queue === queue).map((item) => waitingRow(item, input.today));
  // A Pre-Audit already listed for approval is not repeated as overdue: its row says the deadline has passed.
  const listed = new Set(input.waiting.filter((item) => item.queue === "preaudit").map((item) => item.href));
  const overdue = input.overdue
    .filter((deadline) => !listed.has(deadline.href))
    .map((deadline) => ({
      key: `${deadline.href}-${deadline.kind}-${deadline.label}`,
      title: deadline.label,
      detail: `Was due ${day(deadline.date)}${deadline.next ? ` · ${deadline.next}` : ""}`,
      href: deadline.href,
      action: "Open",
    }));
  const budget = input.overBudget.map((job) => ({ key: `b-${job.id}`, title: job.clientName, detail: `Audit ${job.fy} · over budget`, href: `/jobs/${job.id}`, action: "Open" }));
  return [
    { id: "preaudit", title: "Pre-Audit approvals", rows: of("preaudit") },
    { id: "review", title: "Partner review to clear", rows: of("review") },
    { id: "overdue", title: "Overdue", rows: overdue },
    { id: "other", title: "Other work waiting on you", rows: of("other") },
    { id: "budget", title: "Over budget", rows: budget },
  ];
}
