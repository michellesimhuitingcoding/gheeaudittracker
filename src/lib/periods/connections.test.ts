import { describe, expect, it } from "vitest";
import { periodEnds, statutoryDeadlines } from "@/lib/calendar-deadlines";
import { backlogYears } from "@/lib/jobs/backlog";
import { jobsToOpen } from "@/lib/jobs/to-open";

const rules = { ssmAnnualReturnDays: 30, ssmCircularMonths: 6, ssmLodgeDays: 30, openJobsMonthsAhead: 6 };
const dec = { fyeDay: 31, fyeMonth: 12 };

describe("year ends used by the Calendar", () => {
  it("keeps working from the current year end for a company that never changed it", () => {
    expect(periodEnds({ ...dec, periods: ["2025-12-31"] }, 2024, 2026)).toEqual(["2024-12-31", "2025-12-31", "2026-12-31"]);
    expect(periodEnds(dec, 2025, 2026)).toEqual(["2025-12-31", "2026-12-31"]);
  });
  it("does not invent older year ends for a company that changed its year end, and keeps the recorded ones", () => {
    const ends = periodEnds({ ...dec, periods: ["2025-06-30", "2026-06-30"] }, 2024, 2028);
    expect(ends).toContain("2025-06-30");
    expect(ends).toContain("2026-06-30");
    expect(ends).not.toContain("2024-12-31");
    expect(ends).not.toContain("2025-12-31");
    expect(ends).not.toContain("2026-12-31" + "x");
    expect(ends).toContain("2026-12-31");
    expect(ends).toContain("2027-12-31");
  });
  it("shows an old period's audit date from the recorded period, not from today's year end", () => {
    const client = { id: "c", entityType: "SDN_BHD" as const, services: ["AUDIT" as const], ...dec, incorporationDate: null, closing: false, periods: ["2025-06-30"] };
    const due = statutoryDeadlines([client], [], "2025-12-01", "2026-01-31", undefined);
    // Audit for a 30 June year end is due 6 months later (31 Dec), not tied to a 31 Dec year end.
    expect(due.find((row) => row.kind === "AUDIT" && row.yearEnd === "2025-06-30")?.date).toBe("2025-12-31");
    expect(due.some((row) => row.kind === "AUDIT" && row.yearEnd === "2025-12-31")).toBe(false);
  });
});

describe("Open Jobs after a change of year end", () => {
  const client = { id: "c", name: "Co", entityType: "SDN_BHD" as const, services: ["AUDIT" as const], ...dec, auditJobs: [{ year: 2026, endsOn: "2026-06-30" }], taxJobs: [] };
  it("still lists the new period when an audit already exists for the same calendar year", () => {
    const rows = jobsToOpen([client], "2026-11-01", rules);
    expect(rows.filter((row) => row.form === null).map((row) => row.yearEnd)).toContain("2026-12-31");
  });
  it("hides a period whose audit is already opened, matched by its year end", () => {
    const rows = jobsToOpen([{ ...client, auditJobs: [{ year: 2026, endsOn: "2026-12-31" }] }], "2026-11-01", rules);
    expect(rows.filter((row) => row.form === null).map((row) => row.yearEnd)).not.toContain("2026-12-31");
  });
  it("matches an unlinked job by its year, as before", () => {
    const rows = jobsToOpen([{ ...client, auditJobs: [{ year: 2026 }] }], "2026-11-01", rules);
    expect(rows.filter((row) => row.form === null).map((row) => row.yearEnd)).not.toContain("2026-12-31");
  });
});

describe("backlog by period end", () => {
  it("counts an older short period that ended in the same calendar year as backlog", () => {
    const jobs = [{ year: 2026, endsOn: "2026-06-30", stage: "IN_PROGRESS" as const }, { year: 2026, endsOn: "2026-12-31", stage: "IN_PROGRESS" as const }];
    // In February 2027 the 31 December 2026 period is the latest one, so the earlier short period is behind it.
    expect(backlogYears(dec, jobs, "2027-02-01")).toEqual([2026]);
    // In December 2026 the June period is the latest to have ended, so nothing is behind.
    expect(backlogYears(dec, jobs, "2026-12-15")).toEqual([]);
  });
  it("keeps the year rule for a job with no period", () => {
    expect(backlogYears(dec, [{ year: 2023, stage: "IN_PROGRESS" }, { year: 2026, stage: "IN_PROGRESS" }], "2026-12-15")).toEqual([2023]);
  });
});
