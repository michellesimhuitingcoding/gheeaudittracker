import { describe, expect, it } from "vitest";
import { auditPeriodEnd, monthsBetween } from "@/lib/periods/dates";

const fye = { fyeDay: 30, fyeMonth: 6 };
describe("audit period end", () => {
  it("uses the linked period, not today's year end", () => {
    const job = { year: 2026, period: { endsOn: new Date("2026-12-31T00:00:00Z"), basis: "CREATED" as const } };
    expect(auditPeriodEnd(job, fye)).toEqual({ endsOn: "2026-12-31", uncertain: false });
  });
  it("marks a worked-out date as uncertain, and a confirmed one as certain", () => {
    const period = (basis: "DERIVED" | "CONFIRMED" | "RECORDED") => ({ year: 2025, period: { endsOn: new Date("2025-12-31T00:00:00Z"), basis } });
    expect(auditPeriodEnd(period("DERIVED"), fye).uncertain).toBe(true);
    expect(auditPeriodEnd(period("CONFIRMED"), fye).uncertain).toBe(false);
    expect(auditPeriodEnd(period("RECORDED"), fye).uncertain).toBe(false);
  });
  it("falls back to year and year end for an unlinked job, and says so", () => {
    expect(auditPeriodEnd({ year: 2024 }, fye)).toEqual({ endsOn: "2024-06-30", uncertain: true });
  });
  it("counts the months of an unusual period", () => {
    expect(monthsBetween("2025-06-30", "2025-12-31")).toBe(6);
    expect(monthsBetween("2025-12-31", "2026-12-31")).toBe(12);
    expect(monthsBetween(null, "2026-12-31")).toBeNull();
  });
});
