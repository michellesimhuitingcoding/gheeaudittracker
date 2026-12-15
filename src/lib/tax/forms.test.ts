import { describe, expect, it } from "vitest";
import {
  calculateDueDate,
  checkTaxMove,
  daysUntil,
  inTaxFilter,
  mainFormFor,
  nextTaxStage,
  periodEndFor,
  skipsPartnerReview,
} from "@/lib/tax/forms";

describe("calculateDueDate", () => {
  it("gives Form C 7 months after the year end, to the end of that month", () => {
    expect(calculateDueDate("FORM_C", "2026-12-31")).toBe("2027-07-31");
    expect(calculateDueDate("FORM_C", "2026-06-30")).toBe("2027-01-31");
    expect(calculateDueDate("FORM_C", "2026-07-31")).toBe("2027-02-28");
    expect(calculateDueDate("FORM_C", "2027-07-31")).toBe("2028-02-29");
  });

  it("gives Forms B and P 30 June, and BE and E 30 April, of the following year", () => {
    expect(calculateDueDate("FORM_B", "2026-12-31")).toBe("2027-06-30");
    expect(calculateDueDate("FORM_P", "2026-12-31")).toBe("2027-06-30");
    expect(calculateDueDate("FORM_BE", "2026-12-31")).toBe("2027-04-30");
    expect(calculateDueDate("FORM_E", "2026-12-31")).toBe("2027-04-30");
  });

  it("leaves the forms the firm must set blank", () => {
    for (const form of ["FORM_TP", "CP204", "CP500", "OTHER"] as const) {
      expect(calculateDueDate(form, "2026-12-31")).toBeNull();
    }
  });
});

describe("periods and forms", () => {
  it("uses the client's year end, but the calendar year for BE and E", () => {
    expect(periodEndFor("FORM_C", 2026, { fyeDay: 30, fyeMonth: 6 })).toBe("2026-06-30");
    expect(periodEndFor("FORM_C", 2027, { fyeDay: 29, fyeMonth: 2 })).toBe("2027-02-28");
    expect(periodEndFor("FORM_BE", 2026, { fyeDay: 30, fyeMonth: 6 })).toBe("2026-12-31");
  });

  it("picks the usual return for each client type", () => {
    expect(mainFormFor("SDN_BHD")).toBe("FORM_C");
    expect(mainFormFor("ENTERPRISE")).toBe("FORM_B");
    expect(mainFormFor("ASSOCIATION")).toBe("FORM_TP");
    expect(mainFormFor("INDIVIDUAL")).toBe("FORM_BE");
  });

  it("counts days to a due date", () => {
    expect(daysUntil("2027-07-31", "2027-07-01")).toBe(30);
    expect(daysUntil("2027-07-01", "2027-07-02")).toBe(-1);
  });

  it("filters the Tax jobs page", () => {
    const sdn = { form: "FORM_C", client: { entityType: "SDN_BHD" } } as const;
    const be = { form: "FORM_BE", client: { entityType: "INDIVIDUAL" } } as const;
    expect(inTaxFilter("sdn", sdn)).toBe(true);
    expect(inTaxFilter("enterprise", sdn)).toBe(false);
    expect(inTaxFilter("other", be)).toBe(true);
    expect(inTaxFilter("all", be)).toBe(true);
  });
});

describe("tax stages", () => {
  it("keeps Partner Review for companies and skips it for Enterprise, Individual and small services", () => {
    expect(skipsPartnerReview("FORM_C", "SDN_BHD")).toBe(false);
    expect(skipsPartnerReview("FORM_P", "PARTNERSHIP")).toBe(false);
    expect(skipsPartnerReview("FORM_B", "ENTERPRISE")).toBe(true);
    expect(skipsPartnerReview("FORM_BE", "INDIVIDUAL")).toBe(true);
    expect(skipsPartnerReview("CP204", "SDN_BHD")).toBe(true);
    expect(nextTaxStage("MANAGER_REVIEW", false)).toBe("PARTNER_REVIEW");
    expect(nextTaxStage("MANAGER_REVIEW", true)).toBe("CLIENT_OK");
    expect(nextTaxStage("DONE", false)).toBeNull();
  });

  const people = {
    managerId: "m1",
    partnerId: "p1",
    seniorId: "s1",
    signingPartnerIds: ["p2"],
    assignedStaffIds: ["j1"],
  };

  it("lets only the people doing the job move it", () => {
    expect(checkTaxMove({ id: "s1", role: "SENIOR_1" }, "PREPARING", people, false)).toEqual({ ok: true, to: "MANAGER_REVIEW" });
    expect(checkTaxMove({ id: "j1", role: "JUNIOR_1" }, "DOCS_IN", people, false)).toMatchObject({ ok: true });
    expect(checkTaxMove({ id: "x1", role: "SENIOR_1" }, "PREPARING", people, false)).toMatchObject({ ok: false });
    expect(checkTaxMove({ id: "m1", role: "MANAGER" }, "PREPARING", people, false)).toMatchObject({ ok: false });
    expect(checkTaxMove({ id: "m1", role: "MANAGER" }, "MANAGER_REVIEW", people, false)).toEqual({ ok: true, to: "PARTNER_REVIEW" });
    expect(checkTaxMove({ id: "m9", role: "MANAGER" }, "MANAGER_REVIEW", people, false)).toMatchObject({ ok: false });
    expect(checkTaxMove({ id: "p2", role: "PARTNER" }, "PARTNER_REVIEW", people, false)).toEqual({ ok: true, to: "CLIENT_OK" });
    expect(checkTaxMove({ id: "p9", role: "PARTNER" }, "PARTNER_REVIEW", people, false)).toMatchObject({ ok: false });
    expect(checkTaxMove({ id: "a1", role: "ADMIN" }, "FILED", people, false)).toMatchObject({ ok: false });
    expect(checkTaxMove({ id: "s1", role: "SENIOR_1" }, "DONE", people, false)).toMatchObject({ ok: false });
  });
});
