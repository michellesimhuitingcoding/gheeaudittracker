import { describe, expect, it } from "vitest";
import { homeQueues } from "@/lib/home/partner";
import type { WaitingItem } from "@/lib/home/waiting";

const today = new Date("2026-12-26T00:00:00Z");
const item = (key: string, queue: WaitingItem["queue"], href: string, due: Date | null = null): WaitingItem => ({
  key, href, clientName: key, what: "Audit FY 2025", stage: "x", days: 2, queue, periodEnd: new Date("2025-12-31T00:00:00Z"), due,
});

const base = { today, waiting: [] as WaitingItem[], overdue: [], soon: [], toOpen: 0, actionAlerts: 0, countPlans: [], cp204: [] };
const rows = (queues: ReturnType<typeof homeQueues>) => Object.fromEntries(queues.filter((queue) => queue.rows.length > 0).map((queue) => [queue.id, queue.rows.length]));

describe("the Home checklist", () => {
  it("sorts each decision into its queue and does not repeat a Pre-Audit as overdue", () => {
    const queues = homeQueues({
      ...base,
      role: "PARTNER",
      waiting: [item("a", "preaudit", "/jobs/1/pre-audit", new Date("2026-12-24T00:00:00Z")), item("b", "review", "/jobs/2"), item("c", "other", "/jobs/3")],
      overdue: [
        { date: new Date("2026-12-24T00:00:00Z"), kind: "PRE_AUDIT", label: "Pre-audit a", href: "/jobs/1/pre-audit" },
        { date: new Date("2026-12-20T00:00:00Z"), kind: "PRE_AUDIT", label: "Pre-audit d", href: "/jobs/4/pre-audit", next: "Next: Aina to submit" },
      ],
    });
    expect(rows(queues)).toEqual({ preaudit: 1, review: 1, overdue: 1, other: 1 });
    expect(queues[0].rows[0]).toMatchObject({ href: "/jobs/1/pre-audit?s=review", action: "Review and approve" });
    expect(queues[0].rows[0].detail).toContain("deadline 24/12/2026 passed");
    expect(queues.find((queue) => queue.id === "overdue")!.rows[0].detail).toBe("Was due 20/12/2026 · Next: Aina to submit");
  });

  it("folds backlog years away without alert wording", () => {
    const queues = homeQueues({
      ...base,
      role: "PARTNER",
      overdue: [{ date: new Date("2026-12-20T00:00:00Z"), kind: "PRE_AUDIT", label: "Pre-audit old", href: "/jobs/9/pre-audit", backlog: true }],
    });
    expect(rows(queues)).toEqual({ backlog: 1 });
    expect(queues.find((queue) => queue.id === "backlog")).toMatchObject({ quiet: true });
  });

  it("lists CP204 line by line for Audit Administrative and as one total for the Partner", () => {
    const cp204 = [1, 2].map((n) => ({ key: `k${n}`, client: `c${n}`, detail: "CP204 submission", href: "/tax-jobs/1", overdue: n === 1, on: "2026-12-01" }));
    expect(rows(homeQueues({ ...base, role: "AUDIT_ADMINISTRATIVE", cp204 }))).toEqual({ cp204: 2 });
    const partner = homeQueues({ ...base, role: "PARTNER", cp204 });
    expect(rows(partner)).toEqual({ "cp204-overview": 1 });
    expect(partner.find((queue) => queue.id === "cp204-overview")!.rows[0].title).toBe("1 overdue, 1 to follow up");
  });
});
