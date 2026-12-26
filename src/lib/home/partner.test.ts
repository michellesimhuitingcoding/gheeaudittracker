import { describe, expect, it } from "vitest";
import { partnerQueues } from "@/lib/home/partner";
import type { WaitingItem } from "@/lib/home/waiting";

const today = new Date("2026-12-26T00:00:00Z");
const item = (key: string, queue: WaitingItem["queue"], href: string, due: Date | null = null): WaitingItem => ({
  key, href, clientName: key, what: "Audit FY 2025", stage: "x", days: 2, queue, periodEnd: new Date("2025-12-31T00:00:00Z"), due,
});

describe("the Partner's checklist", () => {
  it("sorts each decision into its queue and does not repeat a Pre-Audit as overdue", () => {
    const queues = partnerQueues({
      today,
      waiting: [item("a", "preaudit", "/jobs/1/pre-audit", new Date("2026-12-24T00:00:00Z")), item("b", "review", "/jobs/2"), item("c", "other", "/jobs/3")],
      overdue: [
        { date: new Date("2026-12-24T00:00:00Z"), kind: "PRE_AUDIT", label: "Pre-audit a", href: "/jobs/1/pre-audit" },
        { date: new Date("2026-12-20T00:00:00Z"), kind: "PRE_AUDIT", label: "Pre-audit d", href: "/jobs/4/pre-audit", next: "Next: Aina to submit" },
      ],
      overBudget: [{ id: "5", clientName: "e", fy: "FY 2025" }],
    });
    expect(queues.map((queue) => [queue.id, queue.rows.length])).toEqual([["preaudit", 1], ["review", 1], ["overdue", 1], ["other", 1], ["budget", 1]]);
    expect(queues[0].rows[0]).toMatchObject({ href: "/jobs/1/pre-audit?s=review", action: "Review and approve" });
    expect(queues[0].rows[0].detail).toContain("year end 31/12/2025");
    expect(queues[0].rows[0].detail).toContain("deadline 24/12/2026 passed");
    expect(queues[2].rows[0].detail).toBe("Was due 20/12/2026 · Next: Aina to submit");
  });
});
