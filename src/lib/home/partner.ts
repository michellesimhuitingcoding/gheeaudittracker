import type { Role } from "@/generated/prisma/enums";
import { isManagerRole } from "@/lib/roles";
import type { Deadline } from "@/lib/dashboard/summary";
import type { Cp204Item } from "@/lib/home/cp204";
import type { StatutoryItem } from "@/lib/home/statutory";
import type { WaitingItem } from "@/lib/home/waiting";

export type OverBudgetRef = { id: string; clientName: string; fy: string };
export type ChecklistRow = { key: string; title: string; detail: string; href: string; action: string; statutory?: boolean; group?: string };
// A quiet list is folded away and is not counted as something to do today.
export type ChecklistQueue = { id: string; title: string; rows: ChecklistRow[]; quiet?: boolean; groups?: readonly { key: string; label: string }[] };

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
  others: readonly WaitingItem[];
  statutory: readonly StatutoryItem[];
  overdue: readonly Deadline[];
  soon: readonly Deadline[];
  toOpen: number;
  countPlans: readonly { clientId: string; client: string; daysToYearEnd: number; counts: string[] }[];
  cp204: readonly Cp204Item[];
};

type When = "today" | "week" | "urgent" | "future";
const DAY_MS = 86_400_000;

// Everyone's Home has the same shape: today, the rest of this week, urgent outstanding, then the folded lists.
// Over budget is deliberately not a reminder here. A line disappears once the action has really been saved.
export function homeQueues(input: HomeInput): ChecklistQueue[] {
  const partner = input.role === "PARTNER";
  // Partners and Managers oversee CP204; Audit Administrative follow it up line by line.
  const oversees = partner || isManagerRole(input.role);
  const todayIso = input.today.toISOString().slice(0, 10);
  const weekIso = new Date(input.today.getTime() + 7 * DAY_MS).toISOString().slice(0, 10);
  const whenOf = (date: Date | string): When => {
    const value = typeof date === "string" ? date : date.toISOString().slice(0, 10);
    return value < todayIso ? "urgent" : value === todayIso ? "today" : value <= weekIso ? "week" : "future";
  };
  const list: Record<When | "backlog" | "verify", ChecklistRow[]> = { today: [], week: [], urgent: [], verify: [], future: [], backlog: [] };
  const tagged = (row: ChecklistRow, tag: string): ChecklistRow => ({ ...row, detail: `${tag} · ${row.detail}` });
  const isDecision = (item: WaitingItem) => item.queue === "preaudit" || item.queue === "review";

  // Statutory overdue comes first in the urgent list, backlog year or not. A job that is also your turn is shown once, with its action.
  const mine = new Map(input.waiting.map((item) => [jobPath(item.href), item]));
  const covered = new Set<string>();
  const cp204Late = input.statutory.filter((item) => item.cp204);
  for (const item of input.statutory) {
    if (partner && item.cp204) continue;
    const turn = mine.get(item.href);
    // A decision or correction waiting on you stays in today's priorities, marked there as statutory overdue.
    if (turn && (isDecision(turn) || turn.returned)) continue;
    if (turn) covered.add(item.href);
    const row = { key: item.key, title: item.client, detail: `${item.verify ? "Lodgement not recorded, please verify" : "Statutory overdue"} · ${item.what} · ${item.verify ? "due date was" : "was due"} ${day(new Date(`${item.due}T00:00:00Z`))}${item.backlog ? " · backlog year" : ""}`, href: item.verify ? (item.record ?? item.href) : item.href, action: item.verify ? "Check" : "Open" };
    list[item.verify ? "verify" : "urgent"].push(turn ? { ...row, href: turn.queue === "preaudit" ? `${turn.href}?s=review` : turn.href, action: actionFor(turn.queue, partner), detail: `${row.detail} · your turn` } : row);
  }
  // Audit Administrative: a CP204 submission past its date is statutory.
  if (!oversees) {
    for (const item of input.cp204.filter((row) => row.overdue && row.key.startsWith("s-"))) {
      list.urgent.push({ key: item.key, title: item.client, detail: `Statutory overdue · ${item.detail}`, href: item.href, action: "Follow up" });
    }
  }
  if (partner && cp204Late.length > 0) {
    list.urgent.push({ key: "cp204-late", title: `CP204: ${cp204Late.length} overdue`, detail: "Statutory overdue · followed up by Audit Administrative", href: "/monitor?filter=overdue", action: "See which" });
  }

  // Work at your turn, by when it is needed.
  for (const item of input.waiting) {
    if (covered.has(jobPath(item.href))) continue;
    const row = waitingRow(item, input.today, partner);
    // Someone is waiting on a decision or a correction, so those come today whatever their year.
    if (isDecision(item) || item.returned) list.today.push(tagged(row, item.returned ? "Sent back to you" : item.queue === "preaudit" ? "Pre-Audit" : "Review"));
    else if (item.backlog) list.backlog.push(row);
    else if (item.due) list[whenOf(item.due)].push(row);
    else list[item.closing ? "week" : "future"].push(row);
  }

  // Internal Pre-Audit deadlines (not statutory).
  const lateByHref = new Map(input.statutory.map((item) => [item.href, item]));
  list.today = list.today.map((row) => {
    const late = lateByHref.get(row.href.replace("?s=review", "").replace(/\/pre-audit$/, ""));
    return late ? { ...row, statutory: true, detail: `${row.detail} · ${late.verify ? "lodgement not recorded, due" : "statutory overdue since"} ${day(new Date(`${late.due}T00:00:00Z`))}` } : row;
  });
  list.today.sort((a, b) => Number(b.statutory ?? false) - Number(a.statutory ?? false));
  // Your own turn first in the urgent list.
  list.urgent.sort((a, b) => Number(b.detail.includes("your turn")) - Number(a.detail.includes("your turn")));

  const listed = new Set([...input.waiting.map((item) => jobPath(item.href)), ...input.statutory.map((item) => item.href)]);
  const deadlineRow = (deadline: Deadline, detail: string): ChecklistRow => ({ key: `${deadline.href}-${deadline.kind}-${deadline.label}`, title: deadline.label, detail, href: deadline.href, action: "Open" });
  for (const deadline of input.overdue) {
    if (listed.has(jobPath(deadline.href))) continue;
    const next = deadline.next ? ` · ${deadline.next}` : "";
    if (deadline.backlog) list.backlog.push(deadlineRow(deadline, `Backlog · Pre-Audit not yet done${next}`));
    else list.urgent.push(deadlineRow(deadline, `Pre-Audit late since ${day(deadline.date)}${next}`));
  }
  for (const deadline of input.soon) {
    if (listed.has(jobPath(deadline.href))) continue;
    list[whenOf(deadline.date)].push(deadlineRow(deadline, `Due ${day(deadline.date)}`));
  }

  // CP204 follow-up.
  const open = input.cp204.filter((item) => !(item.overdue && item.key.startsWith("s-")));
  if (oversees) {
    if (open.length > 0) list.week.push({ key: "cp204-open", title: `CP204: ${open.length} to follow up`, detail: "Followed up by Audit Administrative", href: "/cp204", action: "See CP204" });
  } else {
    for (const item of open) list[item.overdue ? "urgent" : whenOf(item.on)].push({ key: item.key, title: item.client, detail: item.detail, href: item.href, action: "Follow up" });
  }

  if (input.toOpen > 0) list.week.push({ key: "open-jobs", title: `${input.toOpen} ${input.toOpen === 1 ? "company" : "companies"} with a job not opened`, detail: "Staff cannot be assigned until the job is opened", href: "/open-jobs", action: "Open jobs" });
  for (const plan of input.countPlans) {
    list[plan.daysToYearEnd <= 7 ? "week" : "future"].push({ key: `c-${plan.clientId}`, title: plan.client, detail: `Plan the ${plan.counts.join(" and ")} count · year end in ${plan.daysToYearEnd} days`, href: `/clients/${plan.clientId}`, action: "See company" });
  }

  const others = input.others.map((item) => {
    const row = waitingRow(item, input.today, partner);
    return { ...row, action: "Open", detail: `With ${item.waitingFor} · ${row.detail}` };
  });
  return [
    { id: "today", title: "Today's priorities", rows: list.today },
    { id: "week", title: "Rest of this week", rows: list.week },
    { id: "urgent", title: "Urgent outstanding", rows: list.urgent },
    { id: "verify", title: "Lodgement not recorded: verify", rows: list.verify },
    { id: "backlog", title: "Backlog accounts", quiet: true, rows: list.backlog },
    { id: "future", title: "Upcoming and undated work", quiet: true, rows: list.future },
    { id: "others", title: "Waiting for others", quiet: true, rows: others },
  ];
}
