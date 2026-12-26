import { describe, expect, it } from "vitest";
import {
  calculateDueDate,
  checkTaxMove,
  daysUntil,
  formEApplies,
  formEYearToOpen,
  inTaxFilter,
  isNilFormE,
  mainFormFor,
  needsMitrs,
  mitrsDueDate,
  nextTaxStage,
  hasClosingSteps,
  isTaxJobFinished,
  stagesFor,
  taxStageLabelFor,
  periodEndFor,
  revisionWindows,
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

  it("gives Form PT the same 7 months as Form C", () => {
    expect(calculateDueDate("FORM_PT", "2026-12-31")).toBe("2027-07-31");
  });

  it("covers the other returns and employer forms", () => {
    for (const form of ["FORM_M", "FORM_TA", "FORM_TC", "FORM_TF", "FORM_TP"] as const) {
      expect(calculateDueDate(form, "2026-12-31")).toBe("2027-04-30");
    }
    expect(calculateDueDate("FORM_EA", "2026-12-31")).toBe("2027-02-28");
    expect(calculateDueDate("FORM_EA", "2027-12-31")).toBe("2028-02-29");
    expect(calculateDueDate("CP58", "2026-12-31")).toBe("2027-03-31");
  });

  it("gives an appeal 30 days from the notice date, and nothing without one", () => {
    expect(calculateDueDate("FORM_Q", "2025-12-31", "2026-12-01")).toBe("2026-12-31");
    expect(calculateDueDate("FORM_Q", "2025-12-31", "2026-02-10")).toBe("2026-03-12");
    expect(calculateDueDate("FORM_Q", "2025-12-31")).toBeNull();
  });

  it("leaves the forms the firm must set blank", () => {
    for (const form of ["CP204A", "CP500", "CP37", "CP37A", "CP37D", "CP22", "CP22A", "CP21", "FORM_N", "OTHER"] as const) {
      expect(calculateDueDate(form, "2026-12-31")).toBeNull();
    }
  });
});

describe("Form E", () => {
  it("applies to a client with staff or an E number", () => {
    expect(formEApplies({ hasEmployees: "YES", employerENo: null })).toBe(true);
    expect(formEApplies({ hasEmployees: "NO", employerENo: "E1234567" })).toBe(true);
    expect(formEApplies({ hasEmployees: "NO", employerENo: null })).toBe(false);
    expect(formEApplies({ hasEmployees: "NOT_CHECKED", employerENo: "  " })).toBe(false);
    expect(isNilFormE({ hasEmployees: "NO" })).toBe(true);
    expect(isNilFormE({ hasEmployees: "YES" })).toBe(false);
  });

  it("opens from 1 February to 30 June for the year just ended", () => {
    expect(formEYearToOpen("2027-02-01")).toBe(2026);
    expect(formEYearToOpen("2027-06-30")).toBe(2026);
    expect(formEYearToOpen("2027-07-01")).toBeNull();
    expect(formEYearToOpen("2027-12-31")).toBeNull();
    expect(formEYearToOpen("2027-01-31")).toBeNull();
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
    expect(mainFormFor("PLT")).toBe("FORM_PT");
    expect(mainFormFor("ENTERPRISE")).toBe("FORM_B");
    expect(mainFormFor("ASSOCIATION")).toBe("FORM_TF");
    expect(mainFormFor("INDIVIDUAL")).toBe("FORM_BE");
  });

  it("counts days to a due date", () => {
    expect(daysUntil("2027-07-31", "2027-07-01")).toBe(30);
    expect(daysUntil("2027-07-01", "2027-07-02")).toBe(-1);
  });

  it("filters the Tax jobs page", () => {
    const sdn = { form: "FORM_C" } as const;
    const be = { form: "FORM_BE" } as const;
    expect(inTaxFilter("sdn", sdn)).toBe(true);
    expect(inTaxFilter("enterprise", sdn)).toBe(false);
    expect(inTaxFilter("other", be)).toBe(true);
    expect(inTaxFilter("all", be)).toBe(true);
    expect(inTaxFilter("plt", { form: "FORM_PT" })).toBe(true);
    expect(inTaxFilter("other", { form: "FORM_PT" })).toBe(false);
    expect(inTaxFilter("appeals", { form: "FORM_Q" })).toBe(true);
    expect(inTaxFilter("other", { form: "FORM_Q" })).toBe(false);
  });
});

describe("tax stages", () => {
  it("keeps Partner Review for companies and skips it for sole proprietorship, partnership, Individual and small services", () => {
    expect(skipsPartnerReview("FORM_C", "SDN_BHD")).toBe(false);
    expect(skipsPartnerReview("FORM_P", "PARTNERSHIP")).toBe(true);
    expect(skipsPartnerReview("FORM_B", "ENTERPRISE")).toBe(true);
    expect(skipsPartnerReview("FORM_BE", "INDIVIDUAL")).toBe(true);
    expect(skipsPartnerReview("CP204", "SDN_BHD")).toBe(true);
    expect(skipsPartnerReview("FORM_PT", "PLT")).toBe(false);
    expect(skipsPartnerReview("FORM_Q", "SDN_BHD")).toBe(false);
    expect(skipsPartnerReview("CP37", "SDN_BHD")).toBe(true);
    expect(nextTaxStage("MANAGER_REVIEW", false)).toBe("PARTNER_REVIEW");
    expect(nextTaxStage("MANAGER_REVIEW", true)).toBe("CLIENT_OK");
    expect(nextTaxStage("DONE", false)).toBeNull();
    // A Form C starts at drafting and has a Finalisation step; no other form does.
    expect(stagesFor(false, false, true)).toEqual(["PREPARING", "MANAGER_REVIEW", "PARTNER_REVIEW", "FINALISATION", "CLIENT_OK", "FILED", "DONE"]);
    expect(nextTaxStage("PARTNER_REVIEW", false, false, true)).toBe("FINALISATION");
    expect(nextTaxStage("PARTNER_REVIEW", false)).toBe("CLIENT_OK");
    expect(stagesFor(false)).not.toContain("FINALISATION");
    expect(needsMitrs("FORM_PT")).toBe(true);
    expect(needsMitrs("FORM_B")).toBe(false);
    // Statutory date, then e-filing cut-off a month later, then 30 days.
    expect(mitrsDueDate("2026-07-31")).toBe("2026-09-30"); // cut-off 31 Aug 2026
    expect(mitrsDueDate("2026-10-31")).toBe("2026-12-30"); // cut-off 30 Nov 2026
    expect(mitrsDueDate("2027-01-31")).toBe("2027-03-30"); // cut-off 28 Feb 2027
    expect(mitrsDueDate("2027-02-28")).toBe("2027-04-30"); // cut-off 31 Mar 2027
    expect(mitrsDueDate("2027-05-15", true)).toBe("2027-06-14"); // an approved extension
  });

  it("ends an Enterprise Form B with printing and billing, then despatch, and other jobs at Done", () => {
    expect(hasClosingSteps("FORM_B", "ENTERPRISE")).toBe(true);
    expect(hasClosingSteps("FORM_C", "SDN_BHD")).toBe(false);
    expect(hasClosingSteps("CP204", "ENTERPRISE")).toBe(false);
    expect(nextTaxStage("FILED", true, true)).toBe("PRINTING");
    expect(nextTaxStage("PRINTING", true, true)).toBe("DESPATCH");
    expect(nextTaxStage("BILL", true, true)).toBeNull(); // an old stage nothing moves into
    expect(nextTaxStage("DESPATCH", true, true)).toBeNull();
    expect(nextTaxStage("FILED", false, false)).toBe("DONE");
    expect(stagesFor(true, true)).toEqual(["DOCS_IN", "PREPARING", "MANAGER_REVIEW", "CLIENT_OK", "FILED", "PRINTING", "DESPATCH"]);
    expect(stagesFor(false, false)).toEqual(["DOCS_IN", "PREPARING", "MANAGER_REVIEW", "PARTNER_REVIEW", "CLIENT_OK", "FILED", "DONE"]);
    expect(taxStageLabelFor("PREPARING", true)).toBe("Report and tax computation");
    expect(taxStageLabelFor("FILED", true)).toBe("Submitted to LHDN");
    expect(taxStageLabelFor("PREPARING", false)).toBe("Preparing");
    expect(isTaxJobFinished({ stage: "DESPATCH", despatchedAt: null })).toBe(false);
    expect(isTaxJobFinished({ stage: "DESPATCH", despatchedAt: new Date() })).toBe(true);
    expect(isTaxJobFinished({ stage: "DONE", despatchedAt: null })).toBe(true);
  });

  it("has staff send a filed Enterprise return for printing and billing, which Audit Admin and Admin then finish themselves", () => {
    const team = { managerId: "m1", partnerId: "p1", seniorId: "s1", signingPartnerIds: [], assignedStaffIds: [] };
    expect(checkTaxMove({ id: "s1", role: "SENIOR_1" }, "FILED", team, true, true)).toEqual({ ok: true, to: "PRINTING" });
    expect(checkTaxMove({ id: "a1", role: "AUDIT_ADMIN_ASSISTANT" }, "PRINTING", team, true, true)).toMatchObject({ ok: false });
    expect(checkTaxMove({ id: "a1", role: "ADMIN" }, "PRINTING", team, true, true)).toMatchObject({ ok: false });
    expect(checkTaxMove({ id: "s1", role: "SENIOR_1" }, "DESPATCH", team, true, true)).toMatchObject({ ok: false });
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

describe("CP204 estimate due date", () => {
  it("is 30 days before the basis period starts", () => {
    // Corrected 21/12/2026 to LHDN's published examples (the old calculation was one day later).
    expect(calculateDueDate("CP204", "2026-12-31")).toBe("2025-12-01");
    expect(calculateDueDate("CP204", "2027-06-30")).toBe("2026-05-31");
    expect(calculateDueDate("CP204", "2028-02-29")).toBe("2027-01-29");
  });
  it("matches LHDN's four published examples (basis period start, then deadline)", () => {
    // Start 01/01/2023 -> 01/12/2022; 01/03/2023 -> 29/01/2023; 01/07/2023 -> 31/05/2023; 01/10/2023 -> 31/08/2023.
    expect(calculateDueDate("CP204", "2023-12-31")).toBe("2022-12-01");
    expect(calculateDueDate("CP204", "2024-02-29")).toBe("2023-01-29");
    expect(calculateDueDate("CP204", "2024-06-30")).toBe("2023-05-31");
    expect(calculateDueDate("CP204", "2024-09-30")).toBe("2023-08-31");
  });
  it("works CP204B 30 days before the closing date, counted as for CP204 (PR 6/2021 examples 6 and 7)", () => {
    expect(calculateDueDate("CP204B", "2021-09-30")).toBe("2021-08-30");
    expect(calculateDueDate("CP204B", "2021-03-31")).toBe("2021-02-28");
    // Unusual dates: a leap year, a mid-month closing date, a 30-day month and a closing date in early January or March.
    expect(calculateDueDate("CP204B", "2024-03-31")).toBe("2024-02-29");
    expect(calculateDueDate("CP204B", "2025-03-15")).toBe("2025-02-12");
    expect(calculateDueDate("CP204B", "2025-04-30")).toBe("2025-03-30");
    expect(calculateDueDate("CP204B", "2025-01-10")).toBe("2024-12-10");
    expect(calculateDueDate("CP204B", "2024-03-01")).toBe("2024-01-30");
  });
});

describe("CP204 revision windows", () => {
  it("falls in the 6th, 9th and 11th month of the basis period, due the 15th, with a month of notice", () => {
    expect(revisionWindows("2026-12-31")).toEqual([
      { month: 6, opensOn: "2026-05-01", dueOn: "2026-06-15" },
      { month: 9, opensOn: "2026-08-01", dueOn: "2026-09-15" },
      { month: 11, opensOn: "2026-10-01", dueOn: "2026-11-15" },
    ]);
  });

  it("follows a year end that is not December", () => {
    expect(revisionWindows("2026-06-30")).toEqual([
      { month: 6, opensOn: "2025-11-01", dueOn: "2025-12-15" },
      { month: 9, opensOn: "2026-02-01", dueOn: "2026-03-15" },
      { month: 11, opensOn: "2026-04-01", dueOn: "2026-05-15" },
    ]);
  });
});
