import type { Deadline } from "@/lib/dashboard/summary";
import type { WaitingItem } from "@/lib/home/waiting";

// One line of the day's plan: what to do, why it is on the list, and where to do it.
// `action` is the label of the button on the line.
export type PlanLine = { key: string; text: string; why: string; href: string; group: PlanGroup; action: string };
export type PlanGroup = "overdue" | "openJobs" | "turn" | "soon" | "alerts" | "count";

// Most urgent first. This is also the order the lines are listed in.
export const PLAN_ORDER: readonly PlanGroup[] = ["overdue", "openJobs", "turn", "soon", "alerts", "count"];
// Lines shown before "Show more".
export const PLAN_SHOWN = 5;

export type PlanInput = {
  today: Date;
  // Pre-audit deadlines that have passed on the person's clients (Managers and Partners).
  overdue: Deadline[];
  // Deadlines in the next few days (Managers and Partners).
  soon: Deadline[];
  // Jobs at this person's turn.
  waiting: WaitingItem[];
  // Companies waiting for a Manager to open a job.
  toOpen: number;
  // Alerts needing the person's action, including queries.
  actionAlerts: number;
  // Companies whose year end is close and that needed a count last year, with no job opened yet (for the person in charge).
  countPlans: { clientId: string; client: string; daysToYearEnd: number; counts: string[] }[];
};

const DAY = 86_400_000;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const daysFrom = (date: Date, today: Date) => Math.round((date.getTime() - today.getTime()) / DAY);

// The day's plan, built from what the system already knows. Each line says why it is there.
export function buildPlan(input: PlanInput): PlanLine[] {
  const lines: PlanLine[] = [];
  for (const deadline of input.overdue) {
    const late = -daysFrom(deadline.date, input.today);
    lines.push({ key: `o-${deadline.href}-${deadline.kind}`, group: "overdue", text: deadline.label, why: `Deadline passed ${plural(late, "day")} ago${deadline.next ? ` · ${deadline.next}` : ""}`, href: deadline.href, action: "Open job" });
  }
  if (input.toOpen > 0) {
    lines.push({
      key: "open-jobs",
      group: "openJobs",
      text: `${plural(input.toOpen, "company", "companies")} waiting for you to open a job`,
      why: "Staff cannot be assigned until the job is opened",
      href: "/open-jobs",
      action: "Open jobs",
    });
  }
  for (const item of input.waiting) {
    lines.push({
      key: `w-${item.key}`,
      group: "turn",
      text: `${item.clientName}: ${item.what}`,
      why: `${item.stage} · waiting ${item.days === 0 ? "since today" : plural(item.days, "day")}`,
      href: item.href,
      action: "Open job",
    });
  }
  for (const deadline of input.soon) {
    const left = daysFrom(deadline.date, input.today);
    lines.push({ key: `s-${deadline.href}-${deadline.kind}`, group: "soon", text: deadline.label, why: left <= 0 ? "Due today" : `Due in ${plural(left, "day")}`, href: deadline.href, action: "Open job" });
  }
  if (input.actionAlerts > 0) {
    lines.push({
      key: "alerts",
      group: "alerts",
      text: `${plural(input.actionAlerts, "alert")} need${input.actionAlerts === 1 ? "s" : ""} your action`,
      why: "Queries and requests sent to you",
      href: "/notifications",
      action: "See alerts",
    });
  }
  for (const plan of input.countPlans) {
    lines.push({
      key: `c-${plan.clientId}`,
      group: "count",
      text: `${plan.client}: plan the ${plan.counts.join(" and ")} count`,
      why: `Year end in ${plural(plan.daysToYearEnd, "day")} and the job is not opened yet. Ask the Manager.`,
      href: `/clients/${plan.clientId}`,
      action: "See company",
    });
  }
  // Stable: the groups in order, each keeping the order it was built in.
  return lines.map((line, index) => ({ line, index })).sort((a, b) => PLAN_ORDER.indexOf(a.line.group) - PLAN_ORDER.indexOf(b.line.group) || a.index - b.index).map((entry) => entry.line);
}
