import type { Role } from "@/generated/prisma/enums";
import type { Deadline } from "@/lib/dashboard/summary";
import type { Cp204Item } from "@/lib/home/cp204";
import type { WaitingItem } from "@/lib/home/waiting";

export type OverBudgetRef = { id: string; clientName: string; fy: string };
export type ChecklistRow = { key: string; title: string; detail: string; href: string; action: string };
// A quiet list is folded away and is not counted as something to do today.
export type ChecklistQueue = { id: string; title: string; rows: ChecklistRow[]; quiet?: boolean };

const day = (date: Date) => date.toISOString().slice(0, 10).split("-").reverse().join("/");
const waited = (days: number) => (days === 0 ? "since today" : `${days} day${days === 1 ? "" : "s"}`);
const jobPath = (href: string) => href.replace(/\/pre-audit$/, "");

const actionFor = (queue: WaitingItem["queue"], partner: boolean) =>
  queue === "preaudit" ? (partner ? "Review and approve" : "Check") : queue === "review" ? "Clear review" : queue === "prepare" ? "Prepare" : "Open";

const waitingRow = (item: WaitingItem, today: Date, partner: boolean): ChecklistRow => {
  // A backlog year carries no deadline wording: it is followed up, not chased.
  const late = item.backlog || !item.due ? "" : item.due < today ? ` · deadline ${day(item.due)} passed` : ` · due ${day(item.due)}`;
  return {
    key: item.key,
    title: item.clientName,
    detail: `${item.what}${item.periodEnd ? ` · year end ${day(item.periodEnd)}` : ""} · waiting ${waited(item.days)}${late}`,
    href: item.queue === "preaudit" ? `${item.href}?s=review` : item.href,
    action: actionFor(item.queue, partner),
  };
};

export type HomeInput = {
  role: Role;
  today: Date;
  waiting: readonly WaitingItem[];
  overdue: readonly Deadline[];
  soon: readonly Deadline[];
  toOpen: number;
  actionAlerts: number;
  countPlans: readonly { clientId: string; client: string; daysToYearEnd: number; counts: string[] }[];
  cp204: readonly Cp204Item[];
};

// Everyone's Home, one kind of task at a time, in the order to settle them. Built only from facts the system already holds,
// so a line disappears once the action has really been saved. Over budget is deliberately not a reminder here.
export function homeQueues(input: HomeInput): ChecklistQueue[] {
  const partner = input.role === "PARTNER";
  // Someone is waiting on an approval or a review, so those stay in view even for a backlog year.
  const isQuiet = (item: WaitingItem) => item.backlog === true && item.queue !== "preaudit" && item.queue !== "review";
  const of = (queue: WaitingItem["queue"]) => input.waiting.filter((item) => item.queue === queue && !isQuiet(item)).map((item) => waitingRow(item, input.today, partner));
  // A job already listed to approve or prepare is not repeated under its deadline.
  const listed = new Set(input.waiting.filter((item) => item.queue === "preaudit" || item.queue === "prepare").map((item) => jobPath(item.href)));
  const deadlineRow = (deadline: Deadline, detail: string): ChecklistRow => ({ key: `${deadline.href}-${deadline.kind}-${deadline.label}`, title: deadline.label, detail, href: deadline.href, action: "Open" });
  const fresh = (list: readonly Deadline[]) => list.filter((deadline) => !deadline.backlog && !listed.has(jobPath(deadline.href)));
  const backlog = [
    ...input.waiting.filter(isQuiet).map((item) => waitingRow(item, input.today, partner)),
    ...input.overdue.filter((deadline) => deadline.backlog && !listed.has(jobPath(deadline.href))).map((deadline) => deadlineRow(deadline, `Backlog · Pre-Audit not yet done${deadline.next ? ` · ${deadline.next}` : ""}`)),
  ];
  const single = (key: string, title: string, detail: string, href: string, action: string): ChecklistRow[] => [{ key, title, detail, href, action }];
  const cp204Late = input.cp204.filter((item) => item.overdue).length;
  return [
    { id: "preaudit", title: partner ? "Pre-Audit approvals" : "Pre-Audit to check", rows: of("preaudit") },
    { id: "review", title: partner ? "Partner review to clear" : "Review to clear", rows: of("review") },
    // The Partner sees CP204 as one line further down; Audit Administrative follow each one.
    { id: "cp204", title: "CP204 follow-up", rows: partner ? [] : input.cp204.map((item) => ({ key: item.key, title: item.client, detail: item.detail, href: item.href, action: "Follow up" })) },
    { id: "overdue", title: "Overdue", rows: fresh(input.overdue).map((deadline) => deadlineRow(deadline, `Was due ${day(deadline.date)}${deadline.next ? ` · ${deadline.next}` : ""}`)) },
    { id: "open", title: "Jobs to open", rows: input.toOpen > 0 ? single("open-jobs", `${input.toOpen} ${input.toOpen === 1 ? "company" : "companies"} waiting for a job to be opened`, "Staff cannot be assigned until the job is opened", "/open-jobs", "Open jobs") : [] },
    { id: "prepare", title: "Pre-Audit to prepare", rows: of("prepare") },
    { id: "other", title: "Other work waiting on you", rows: of("other") },
    { id: "soon", title: "Due in 7 days", rows: fresh(input.soon).map((deadline) => deadlineRow(deadline, `Due ${day(deadline.date)}`)) },
    { id: "alerts", title: "Alerts to act on", rows: input.actionAlerts > 0 ? single("alerts", `${input.actionAlerts} alert${input.actionAlerts === 1 ? "" : "s"}`, "Queries and requests sent to you", "/notifications", "See alerts") : [] },
    { id: "count", title: "Stock and cash counts to plan", rows: input.countPlans.map((plan) => ({ key: `c-${plan.clientId}`, title: plan.client, detail: `Plan the ${plan.counts.join(" and ")} count · year end in ${plan.daysToYearEnd} days`, href: `/clients/${plan.clientId}`, action: "See company" })) },
    { id: "cp204-overview", title: "CP204 overview", quiet: true, rows: partner && input.cp204.length > 0 ? single("cp204-all", `${cp204Late} overdue, ${input.cp204.length - cp204Late} to follow up`, "Followed up by Audit Administrative", "/cp204", "See CP204") : [] },
    { id: "backlog", title: "Backlog accounts", quiet: true, rows: backlog },
  ];
}
