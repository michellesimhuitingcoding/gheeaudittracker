import { describe, expect, it } from "vitest";
import { jobsToOpen, needsCountPlan, urgentCount, type ToOpenClient } from "@/lib/jobs/to-open";
import { DEFAULT_SSM_RULES } from "@/lib/ssm/dates";

const rules = { ...DEFAULT_SSM_RULES, openJobsMonthsAhead: 6 };
const client: ToOpenClient = {
  id: "a",
  name: "Alpha",
  entityType: "SDN_BHD",
  services: ["AUDIT", "TAX"],
  fyeDay: 31,
  fyeMonth: 12,
  auditJobs: [{ year: 2025 }],
  taxJobs: [],
};
const find = (rows: ReturnType<typeof jobsToOpen>, label: string) => rows.find((row) => row.label === label);

describe("jobs to open", () => {
  it("lists the audit ahead of the year end, then as open now, then overdue", () => {
    expect(find(jobsToOpen([client], "2026-06-01", rules), "Audit FY 2026")).toBeUndefined();
    expect(find(jobsToOpen([client], "2026-07-01", rules), "Audit FY 2026")).toMatchObject({ status: "plan", due: "2027-07-30" });
    expect(find(jobsToOpen([client], "2027-01-01", rules), "Audit FY 2026")).toMatchObject({ status: "now" });
    expect(find(jobsToOpen([client], "2027-08-01", rules), "Audit FY 2026")).toMatchObject({ status: "overdue" });
  });

  it("follows the number of months in Settings", () => {
    expect(find(jobsToOpen([client], "2026-07-01", { ...rules, openJobsMonthsAhead: 3 }), "Audit FY 2026")).toBeUndefined();
  });

  it("leaves out jobs already opened, and Form C after an audit", () => {
    const rows = jobsToOpen([{ ...client, auditJobs: [{ year: 2025 }, { year: 2026 }] }], "2027-01-01", rules);
    expect(find(rows, "Audit FY 2026")).toBeUndefined();
    expect(find(rows, "Form C 2026")).toBeUndefined();
  });

  it("lists the main return of a company with no audit, and CP204 by its own date", () => {
    const rows = jobsToOpen([{ ...client, entityType: "PLT", services: ["TAX"] }], "2026-12-18", rules);
    expect(find(rows, "Form PT 2026")).toMatchObject({ status: "plan", due: "2027-07-31" });
    expect(find(rows, "CP204 2027")).toMatchObject({ status: "overdue", due: "2026-12-01" });
    expect(urgentCount(rows)).toBeGreaterThan(0);
  });
});

describe("order and waiting", () => {
  it("puts the most urgent first and counts the days waiting", () => {
    const rows = jobsToOpen([client, { ...client, id: "b", name: "Beta", fyeMonth: 6 }], "2027-01-10", rules);
    const order = rows.map((row) => row.status);
    expect(order).toEqual([...order].sort((a, b) => ({ overdue: 0, now: 1, plan: 2 })[a] - ({ overdue: 0, now: 1, plan: 2 })[b]));
    expect(rows.find((row) => row.client === "Alpha" && row.label === "Audit FY 2026")).toMatchObject({ status: "now", waiting: 10, yearEndIn: null });
  });

  it("flags a count plan 30 days before the year end, from last year's job", () => {
    const counted = { ...client, auditJobs: [{ year: 2025, needsStockCount: true, needsPpeSighting: true }] };
    const soon = find(jobsToOpen([counted], "2026-12-06", rules), "Audit FY 2026")!;
    expect(soon).toMatchObject({ status: "plan", waiting: null, yearEndIn: 25, lastCounts: ["Stock", "PPE"] });
    expect(needsCountPlan(soon)).toBe(true);
    expect(needsCountPlan(find(jobsToOpen([counted], "2026-10-01", rules), "Audit FY 2026")!)).toBe(false);
    expect(needsCountPlan(find(jobsToOpen([client], "2026-12-06", rules), "Audit FY 2026")!)).toBe(false);
  });

  it("lists the second return when two periods end in the same calendar year", () => {
    // Year end changed from 30/06 to 31/12: the 30/06/2026 Form B and CP204 exist; the 31/12/2026 ones do not.
    const ent: ToOpenClient = { ...client, entityType: "ENTERPRISE", services: ["TAX"], auditJobs: [], taxJobs: [{ form: "FORM_B", periodEnd: new Date("2026-06-30T00:00:00Z") }] };
    expect(jobsToOpen([ent], "2027-01-05", rules).some((row) => row.form === "FORM_B" && row.yearEnd === "2026-12-31")).toBe(true);
    const plt: ToOpenClient = { ...client, entityType: "PLT", services: ["TAX"], auditJobs: [], taxJobs: [{ form: "CP204", periodEnd: new Date("2027-06-30T00:00:00Z") }] };
    expect(jobsToOpen([plt], "2026-11-01", rules).some((row) => row.form === "CP204" && row.yearEnd === "2027-12-31")).toBe(true);
  });
});
