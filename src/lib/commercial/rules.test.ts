import { describe, expect, it } from "vitest";
import { baselineFigure, compareSales, combinedFee, currentFee, formatRm, periodMonths, periodProblem, summarise, NOT_RECORDED, type Figure } from "@/lib/commercial/rules";
import { canConfirmSales, canEnterSales, canReviseFees, canViewFees, canViewSales } from "@/lib/commercial/permissions";

const p = (start: string, end: string, cents: number, status: "PRELIMINARY" | "FINALISED" = "FINALISED") => ({ periodStart: start, periodEnd: end, amountCents: cents, status });
const fig = (state: Figure["state"], cents: number | null): Figure => ({ state, cents, periodEnd: null });

describe("year-on-year comparison", () => {
  it("shows Not available when either year is missing, never zero", () => {
    expect(compareSales(null, p("2025-01-01", "2025-12-31", 100)).kind).toBe("UNAVAILABLE");
    expect(compareSales(p("2026-01-01", "2026-12-31", 100), null).kind).toBe("UNAVAILABLE");
  });
  it("does not divide by a nil previous year", () => {
    const result = compareSales(p("2026-01-01", "2026-12-31", 500000), p("2025-01-01", "2025-12-31", 0));
    expect(result).toMatchObject({ kind: "PREVIOUS_NIL", changeCents: 500000 });
    expect(JSON.stringify(result)).not.toContain("Infinity");
  });
  it("gives a percentage for like periods", () => {
    expect(compareSales(p("2026-01-01", "2026-12-31", 120000), p("2025-01-01", "2025-12-31", 100000))).toMatchObject({ kind: "COMPARED", changePct: 20, differentLength: false });
  });
  it("keeps the actual figures and gives only an annualised estimate when the periods differ", () => {
    const result = compareSales(p("2026-01-01", "2026-12-31", 120000), p("2025-07-01", "2025-12-31", 50000));
    expect(result).toMatchObject({ kind: "COMPARED", changeCents: 70000, changePct: null, differentLength: true, monthsCurrent: 12, monthsPrevious: 6, annualisedPreviousCents: 100000, annualisedChangePct: 20 });
  });
  it("flags a Preliminary figure", () => {
    expect(compareSales(p("2026-01-01", "2026-12-31", 2, "PRELIMINARY"), p("2025-01-01", "2025-12-31", 1))).toMatchObject({ preliminary: true });
  });
});

describe("periods", () => {
  it("measures months and refuses more than 18", () => {
    expect(periodMonths("2026-01-01", "2026-12-31")).toBe(12);
    expect(periodMonths("2025-07-01", "2026-12-31")).toBe(18);
    expect(periodProblem("2025-06-01", "2026-12-31")).toContain("18 months");
    expect(periodProblem("2026-12-31", "2026-01-01")).toContain("after");
    expect(periodProblem("2026-01-01", "2026-12-31")).toBeNull();
  });
  it("formats missing as Not recorded, zero as RM 0.00", () => {
    expect(formatRm(null)).toBe("Not recorded");
    expect(formatRm(0)).toBe("RM 0.00");
    expect(formatRm(240000000)).toBe("RM 2,400,000.00");
  });
});

describe("which fee is in force", () => {
  it("uses the latest revision whose effective date has arrived", () => {
    const revisions = [
      { revisionNo: 1, effectiveFrom: "2026-01-01" },
      { revisionNo: 2, effectiveFrom: "2026-06-01" },
      { revisionNo: 3, effectiveFrom: "2027-03-01" },
    ];
    expect(currentFee(revisions, "2026-12-21")?.revisionNo).toBe(2);
    expect(currentFee(revisions, "2025-12-31")).toBeNull();
  });
});

describe("planning baseline", () => {
  const rows = [
    { periodEnd: "2025-12-31", cents: 300000, notApplicable: false, settled: true },
    { periodEnd: "2026-12-31", cents: 320000, notApplicable: false, settled: false },
  ];
  it("tells Confirmed, Preliminary, Carried forward and Not recorded apart", () => {
    expect(baselineFigure(rows, "2026-12-31").state).toBe("PRELIMINARY");
    expect(baselineFigure([{ ...rows[1], settled: true }], "2026-12-31").state).toBe("CONFIRMED");
    expect(baselineFigure(rows, "2027-12-31")).toMatchObject({ state: "CARRIED_FORWARD", cents: 300000, periodEnd: "2025-12-31" });
    expect(baselineFigure([rows[1]], "2027-12-31")).toEqual(NOT_RECORDED);
    expect(baselineFigure([], "2027-12-31")).toEqual(NOT_RECORDED);
    expect(baselineFigure([{ periodEnd: "2026-12-31", cents: null, notApplicable: true, settled: true }], "2026-12-31").state).toBe("NOT_APPLICABLE");
  });
});

describe("totals", () => {
  const a = { clientId: "a", sales: fig("CONFIRMED", 1000), audit: fig("CONFIRMED", 300), tax: fig("PRELIMINARY", 100) };
  const b = { clientId: "b", sales: fig("NOT_RECORDED", null), audit: fig("CARRIED_FORWARD", 200), tax: fig("NOT_RECORDED", null) };
  const c = { clientId: "c", sales: fig("PRELIMINARY", 50), audit: fig("CONFIRMED", 400), tax: fig("NOT_APPLICABLE", null) };
  it("counts each company once however many times it is listed", () => {
    const once = summarise([a, b, c]);
    const repeated = summarise([a, a, b, c, c, a]);
    expect(repeated).toEqual(once);
    expect(once.companies).toBe(3);
  });
  it("keeps each state apart, and never adds a missing figure as zero", () => {
    const s = summarise([a, b, c]);
    expect(s.sales).toMatchObject({ confirmed: 1000, preliminary: 50, confirmedN: 1, preliminaryN: 1, carriedForwardN: 0, notRecorded: 1 });
    expect(s.audit).toMatchObject({ confirmed: 700, carriedForward: 200 });
    expect(s.tax).toMatchObject({ preliminary: 100, notRecorded: 1, notApplicable: 1 });
    // a is combined (preliminary because its tax part is), b is incomplete, c is audit only.
    expect(s.combined).toMatchObject({ confirmed: 400, preliminary: 400, carriedForward: 0, confirmedN: 1, preliminaryN: 1, carriedForwardN: 0 });
    expect(s.incompleteCombined).toBe(1);
  });
  it("leaves out figures the viewer may not see", () => {
    const s = summarise([{ clientId: "a", sales: fig("CONFIRMED", 1000), audit: null, tax: null }]);
    expect(s.sales.confirmed).toBe(1000);
    expect(s.audit.companies).toBe(0);
  });
  it("gives a combined fee only when no part is missing", () => {
    expect(combinedFee(fig("CONFIRMED", 300), fig("CONFIRMED", 100))).toEqual({ cents: 400, complete: true, knownCents: 400 });
    expect(combinedFee(fig("CONFIRMED", 300), NOT_RECORDED)).toEqual({ cents: 0, complete: false, knownCents: 300 });
  });
});

describe("who may see and change what", () => {
  const team = { managerId: "m", jointManagerIds: ["j"], seniorId: "s", assignedStaffIds: ["u"] };
  const as = (role: string, id: string) => ({ id, role: role as never });
  it("lets the job team see and enter sales but never see fees", () => {
    for (const person of [as("SENIOR_1", "s"), as("JUNIOR_1", "u")]) {
      expect(canViewSales(person, team)).toBe(true);
      expect(canEnterSales(person, team)).toBe(true);
      expect(canConfirmSales(person, team)).toBe(false);
      expect(canViewFees(person, team)).toBe(false);
      expect(canReviseFees(person, team)).toBe(false);
    }
    expect(canViewSales(as("SENIOR_1", "other"), team)).toBe(false);
    expect(canViewSales(as("SECRETARIAL", "x"), team)).toBe(false);
  });
  it("gives primary and joint Managers the same rights, and other Managers none", () => {
    for (const id of ["m", "j"]) {
      expect(canConfirmSales(as("MANAGER", id), team)).toBe(true);
      expect(canReviseFees(as("MANAGER", id), team)).toBe(true);
    }
    expect(canViewFees(as("MANAGER", "z"), team)).toBe(false);
    expect(canViewSales(as("MANAGER", "z"), team)).toBe(false);
  });
  it("lets Partner and Master Admin do all, Admin and the audit admin side view fees only", () => {
    for (const role of ["PARTNER", "MASTER_ADMIN"]) expect([canViewFees, canReviseFees, canConfirmSales].map((fn) => fn(as(role, "x"), team))).toEqual([true, true, true]);
    for (const role of ["ADMIN", "AUDIT_ADMINISTRATIVE", "AUDIT_ADMIN_ASSISTANT"]) {
      expect(canViewFees(as(role, "x"), team)).toBe(true);
      expect(canReviseFees(as(role, "x"), team)).toBe(false);
      expect(canConfirmSales(as(role, "x"), team)).toBe(false);
    }
    expect(canEnterSales(as("ADMIN", "x"), team)).toBe(false);
    expect(canEnterSales(as("AUDIT_ADMINISTRATIVE", "x"), team)).toBe(true);
  });
});
