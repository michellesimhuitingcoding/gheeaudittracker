import { describe, expect, it } from "vitest";
import { buildPlan, type PlanInput } from "@/lib/home/plan";

const today = new Date("2026-12-18T00:00:00Z");
const base: PlanInput = { today, overdue: [], soon: [], waiting: [], toOpen: 0, actionAlerts: 0, countPlans: [] };
const waiting = (key: string, days: number) => ({ key, href: `/jobs/${key}`, clientName: `Co ${key}`, what: "Audit FY 2026", stage: "In progress", days, queue: "other" as const, periodEnd: null, due: null });

describe("the day's plan", () => {
  it("is empty when nothing is planned", () => {
    expect(buildPlan(base)).toEqual([]);
  });

  it("lists the most urgent first, each with a reason", () => {
    const plan = buildPlan({
      ...base,
      soon: [{ date: new Date("2026-12-21T00:00:00Z"), kind: "FORM_C", label: "Form C: Delta", href: "/clients/d" }],
      overdue: [{ date: new Date("2026-12-15T00:00:00Z"), kind: "PRE_AUDIT", label: "Pre-audit: Alpha", href: "/jobs/a" }],
      waiting: [waiting("b", 2), waiting("c", 9)],
      toOpen: 3,
      actionAlerts: 2,
      countPlans: [{ clientId: "x", client: "XYZ Trading", daysToYearEnd: 13, counts: ["Stock", "PPE"] }],
    });
    expect(plan.map((line) => line.group)).toEqual(["overdue", "openJobs", "turn", "turn", "soon", "alerts", "count"]);
    expect(plan[0].why).toBe("Deadline passed 3 days ago");
    expect(plan[1].text).toBe("3 companies waiting for you to open a job");
    expect(plan[2].why).toBe("In progress · waiting 2 days");
    expect(plan[4].why).toBe("Due in 3 days");
    expect(plan[5].text).toBe("2 alerts need your action");
    expect(plan[6].text).toBe("XYZ Trading: plan the Stock and PPE count");
  });

  it("says who acts next on an overdue Pre-Audit", () => {
    const plan = buildPlan({ ...base, overdue: [{ date: new Date("2026-12-16T00:00:00Z"), kind: "PRE_AUDIT", label: "Pre-audit: Alpha", href: "/jobs/a", next: "Next: Aina to submit" }] });
    expect(plan[0].why).toBe("Deadline passed 2 days ago · Next: Aina to submit");
  });

  it("keeps the order it was given within a group, and says today and singular properly", () => {
    const plan = buildPlan({ ...base, waiting: [waiting("a", 0), waiting("b", 1)], toOpen: 1, actionAlerts: 1 });
    expect(plan.map((line) => line.key)).toEqual(["open-jobs", "w-a", "w-b", "alerts"]);
    expect(plan[0].text).toBe("1 company waiting for you to open a job");
    expect(plan[1].why).toBe("In progress · waiting since today");
    expect(plan[2].why).toBe("In progress · waiting 1 day");
    expect(plan[3].text).toBe("1 alert needs your action");
  });
});
