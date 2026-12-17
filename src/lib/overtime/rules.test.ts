import { describe, expect, it } from "vitest";
import { canClaimOvertime, closingDate, csvCell, openClaimMonths, payrollCsv, suggestedManager } from "@/lib/overtime/rules";

describe("overtime rules", () => {
  it("keeps last month open up to and including the closing day", () => {
    expect(openClaimMonths("2026-12-06", 6)).toEqual([{ year: 2026, month: 11 }, { year: 2026, month: 12 }]);
    expect(openClaimMonths("2026-12-07", 6)).toEqual([{ year: 2026, month: 12 }]);
    expect(openClaimMonths("2027-01-02", 6)[0]).toEqual({ year: 2026, month: 12 });
  });

  it("closes a month on that day of the next month", () => {
    expect(closingDate({ year: 2026, month: 12 }, 6)?.toISOString().slice(0, 10)).toBe("2027-01-06");
    expect(closingDate({ year: 2026, month: 12 }, 0)).toBeNull();
  });

  it("lets staff claim, not Managers or Partners", () => {
    expect(canClaimOvertime("JUNIOR_1")).toBe(true);
    expect(canClaimOvertime("MANAGER")).toBe(false);
    expect(canClaimOvertime("PARTNER")).toBe(false);
  });

  it("offers the Manager of the clients that took most of the hours", () => {
    expect(suggestedManager([{ hours: 1, managerId: "a" }, { hours: 3, managerId: "b" }, { hours: 9, managerId: null }])).toBe("b");
    expect(suggestedManager([])).toBe("");
  });

  it("writes a payroll file that Excel cannot run as a formula", () => {
    expect(csvCell('=1+1 "x"')).toBe('"\'=1+1 ""x"""');
    const csv = payrollCsv([
      { staffId: "D01", name: "Aida", year: 2026, month: 12, hours: 2.5, manager: "M", partner: "P", approvedOn: "2027-01-05", lines: [{ date: "2026-12-10", hours: 2.5, client: "A & B", job: "Audit FY 2026", note: "Count" }] },
    ]);
    expect(csv).toContain('"D01","Aida","December 2026","2026-12-10",2.5,"A & B","Audit FY 2026","Count","M","P","2027-01-05"');
  });
});
