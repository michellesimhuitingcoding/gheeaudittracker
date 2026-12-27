import { describe, expect, it } from "vitest";
import { homeQueues } from "@/lib/home/partner";
import type { WaitingItem } from "@/lib/home/waiting";

const today = new Date("2026-12-26T00:00:00Z");
const item = (key: string, queue: WaitingItem["queue"], href: string, due: Date | null = null): WaitingItem => ({
  key, href, clientName: key, what: "Audit FY 2025", stage: "x", days: 2, queue, periodEnd: new Date("2025-12-31T00:00:00Z"), due,
});

const base = { today, waiting: [] as WaitingItem[], others: [] as WaitingItem[], statutory: [], overdue: [], soon: [], toOpen: 0, countPlans: [], cp204: [] };
const rows = (queues: ReturnType<typeof homeQueues>) => Object.fromEntries(queues.filter((queue) => queue.rows.length > 0).map((queue) => [queue.id, queue.rows.length]));
const get = (queues: ReturnType<typeof homeQueues>, id: string) => queues.find((queue) => queue.id === id)!;

describe("the Home checklist", () => {
  it("puts decisions and late work today, near deadlines this week, the rest folded", () => {
    const queues = homeQueues({
      ...base,
      role: "PARTNER",
      waiting: [item("a", "preaudit", "/jobs/1/pre-audit", new Date("2026-12-24T00:00:00Z")), item("b", "review", "/jobs/2"), item("c", "other", "/jobs/3", new Date("2026-12-30T00:00:00Z")), item("d", "other", "/jobs/4")],
      others: [{ ...item("e", "other", "/jobs/5"), waitingFor: "Manager" }],
      overdue: [
        { date: new Date("2026-12-24T00:00:00Z"), kind: "PRE_AUDIT", label: "Pre-audit a", href: "/jobs/1/pre-audit" },
        { date: new Date("2026-12-20T00:00:00Z"), kind: "PRE_AUDIT", label: "Pre-audit f", href: "/jobs/6/pre-audit", next: "Next: Aina to submit" },
        { date: new Date("2026-12-10T00:00:00Z"), kind: "PRE_AUDIT", label: "Pre-audit old", href: "/jobs/9/pre-audit", backlog: true },
      ],
    });
    expect(rows(queues)).toEqual({ today: 2, urgent: 1, week: 1, future: 1, others: 1, backlog: 1 });
    expect(get(queues, "today").rows[0]).toMatchObject({ href: "/jobs/1/pre-audit?s=review", action: "Review and approve" });
    expect(get(queues, "urgent").rows[0].detail).toBe("Pre-Audit late since 20/12/2026 · Next: Aina to submit");
    expect(get(queues, "others").rows[0].detail).toContain("With Manager");
  });

  it("never folds away a statutory overdue item, even for a backlog year, and shows a job once", () => {
    const queues = homeQueues({
      ...base,
      role: "SENIOR_1",
      waiting: [{ ...item("a", "other", "/jobs/1"), backlog: true }],
      statutory: [{ key: "s1", client: "a", what: "Audited accounts to SSM", due: "2025-07-30", href: "/jobs/1", backlog: true }],
    });
    expect(rows(queues)).toEqual({ urgent: 1 });
    expect(get(queues, "urgent").rows[0].detail).toContain("backlog year · your turn");
  });

  it("lists CP204 line by line for Audit Administrative and as totals for the Partner", () => {
    const cp204 = [
      { key: "s-1", client: "c1", detail: "CP204 submission", href: "/tax-jobs/1", overdue: true, on: "2026-12-01" },
      { key: "r-2", client: "c2", detail: "Ask about revising", href: "/tax-jobs/2", overdue: false, on: "2026-12-30" },
    ];
    expect(rows(homeQueues({ ...base, role: "AUDIT_ADMINISTRATIVE", cp204 }))).toEqual({ urgent: 1, week: 1 });
    // A Manager oversees: one line, not one per company.
    expect(rows(homeQueues({ ...base, role: "MANAGER", cp204 }))).toEqual({ week: 1 });
    const partner = homeQueues({ ...base, role: "PARTNER", cp204, statutory: [{ key: "st-1", client: "c1", what: "CP204", due: "2026-12-01", href: "/tax-jobs/1", cp204: true }] });
    expect(rows(partner)).toEqual({ urgent: 1, week: 1 });
    expect(get(partner, "urgent").rows[0].title).toBe("CP204: 1 overdue");
  });

  it("keeps a decision in today's priorities even when the job is statutory overdue", () => {
    const queues = homeQueues({
      ...base,
      role: "PARTNER",
      waiting: [item("a", "preaudit", "/jobs/1/pre-audit"), item("b", "review", "/jobs/2")],
      statutory: [{ key: "s2", client: "b", what: "Audited accounts to SSM", due: "2026-07-30", href: "/jobs/2" }],
    });
    expect(rows(queues)).toEqual({ today: 2 });
    expect(get(queues, "today").rows[0]).toMatchObject({ title: "b", statutory: true, action: "Clear review" });
    expect(get(queues, "today").rows[0].detail).toContain("statutory overdue since 30/07/2026");
  });
});
