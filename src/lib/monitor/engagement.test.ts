import { describe, expect, it } from "vitest";
import { engagementOf, matchesDetail, parseDetailFilters, type FilterFacts } from "./engagement";

const base = { services: ["AUDIT", "TAX", "SECRETARIAL"], entityType: "SDN_BHD", auditable: true };

describe("overall engagement status", () => {
  it("is complete only when every applicable obligation is done, with CP204 and Form E judged on their own", () => {
    const done = engagementOf({ ...base, auditJobs: [{ open: false, mbrsDone: true }], taxJobs: [{ form: "FORM_C", open: false, mitrsDone: true }, { form: "CP204", open: false, mitrsDone: false }] });
    expect(done.overall).toBe("COMPLETE");
    const owing = engagementOf({ ...base, auditJobs: [{ open: false, mbrsDone: true }], taxJobs: [{ form: "FORM_C", open: false, mitrsDone: true }, { form: "FORM_E", open: true, mitrsDone: false }] });
    expect(owing.overall).toBe("OUTSTANDING");
    expect(owing.items.find((i) => i.key === "OTHER_TAX")).toMatchObject({ status: "OUTSTANDING" });
  });
  it("keeps Form C, MITRS and MBRS apart, and does not treat missing information as done", () => {
    const r = engagementOf({ ...base, auditJobs: [{ open: true, mbrsDone: false }], taxJobs: [{ form: "FORM_C", open: false, mitrsDone: false }] });
    const by = Object.fromEntries(r.items.map((i) => [i.key, i.status]));
    expect(by).toMatchObject({ AUDIT: "OUTSTANDING", FORM_C: "COMPLETED", MITRS: "OUTSTANDING", MBRS: "OUTSTANDING" });
    const none = engagementOf({ ...base, auditJobs: [], taxJobs: [] });
    expect(none.overall).toBe("NOT_RECORDED");
    expect(none.items.every((i) => i.status === "NOT_RECORDED" || i.status === "NOT_APPLICABLE")).toBe(true);
  });
  it("marks what does not apply as not applicable, never outstanding", () => {
    const r = engagementOf({ services: ["TAX"], entityType: "ENTERPRISE", auditable: false, auditJobs: [], taxJobs: [{ form: "FORM_B", open: false, mitrsDone: false }] });
    const by = Object.fromEntries(r.items.map((i) => [i.key, i.status]));
    expect(by).toMatchObject({ AUDIT: "NOT_APPLICABLE", FORM_C: "NOT_APPLICABLE", MITRS: "NOT_APPLICABLE", MBRS: "NOT_APPLICABLE", OTHER_TAX: "COMPLETED" });
    expect(r.overall).toBe("COMPLETE");
  });
});

const facts: FilterFacts = {
  services: ["AUDIT", "TAX"],
  audits: [
    { periodEnd: "2026-06-30", stage: "PRE_AUDIT", preAudit: "SUBMITTED", reportAcknowledged: false, mbrsDone: false, hasXbrl: false, open: true, archived: false },
    { periodEnd: "2026-12-31", stage: "IN_PROGRESS", preAudit: "APPROVED", reportAcknowledged: false, mbrsDone: false, hasXbrl: false, open: true, archived: false },
  ],
  taxes: [{ form: "CP204", periodEnd: "2026-12-31", open: true, filed: false, mitrsDone: false }],
  unopened: [],
};
describe("an old closed job does not stand in for a period nobody has opened", () => {
  it("is not recorded, not completed, when the latest ended period has no job", () => {
    const old = engagementOf({ ...base, expectedEnd: "2026-12-31", auditJobs: [{ open: false, mbrsDone: true, periodEnd: "2025-12-31" }], taxJobs: [{ form: "FORM_C", open: false, mitrsDone: true, periodEnd: "2025-12-31" }] });
    const by = Object.fromEntries(old.items.map((i) => [i.key, i.status]));
    expect(by).toMatchObject({ AUDIT: "NOT_RECORDED", FORM_C: "NOT_RECORDED", MBRS: "NOT_RECORDED" });
    expect(old.overall).toBe("NOT_RECORDED");
    const current = engagementOf({ ...base, expectedEnd: "2026-12-31", auditJobs: [{ open: false, mbrsDone: true, periodEnd: "2026-12-31" }], taxJobs: [{ form: "FORM_C", open: false, mitrsDone: true, periodEnd: "2026-12-31" }] });
    expect(current.overall).toBe("COMPLETE");
  });
});

describe("service and detail filters", () => {
  it("matches a company once, however many periods, jobs or filters it meets", () => {
    expect(matchesDetail(parseDetailFilters({ service: "audit" }), facts)).toBe(true);
    expect(matchesDetail(parseDetailFilters({ service: "secretarial" }), facts)).toBe(false);
    expect(matchesDetail(parseDetailFilters({ preaudit: "SUBMITTED", period: "2026-06-30" }), facts)).toBe(true);
    // Corrected: the submitted Pre-Audit belongs to the June period, so asking for it on the December period matches nothing.
    expect(matchesDetail(parseDetailFilters({ preaudit: "SUBMITTED", period: "2026-12-31" }), facts)).toBe(false);
    expect(matchesDetail(parseDetailFilters({ form: "FORM_C" }), facts)).toBe(false);
    expect(matchesDetail(parseDetailFilters({ form: "CP204", service: "tax" }), facts)).toBe(true);
  });
  it("needs one job to meet every audit filter, not different periods meeting different halves", () => {
    // The June period is at Pre-Audit and submitted; only the December period is approved. Asking for both at once matches neither.
    expect(matchesDetail(parseDetailFilters({ stage: "IN_PROGRESS", preaudit: "SUBMITTED" }), facts)).toBe(false);
    expect(matchesDetail(parseDetailFilters({ stage: "PRE_AUDIT", preaudit: "SUBMITTED" }), facts)).toBe(true);
    // A period filter applies to the same job as the stage filter.
    expect(matchesDetail(parseDetailFilters({ stage: "PRE_AUDIT", period: "2026-12-31" }), facts)).toBe(false);
    expect(matchesDetail(parseDetailFilters({ stage: "PRE_AUDIT", period: "2026-06-30" }), facts)).toBe(true);
    // The period and form are met by the same tax job.
    expect(matchesDetail(parseDetailFilters({ form: "CP204", period: "2026-06-30" }), facts)).toBe(false);
    expect(matchesDetail(parseDetailFilters({ form: "CP204", period: "2026-12-31" }), facts)).toBe(true);
  });
  it("ignores values it does not know", () => {
    expect(parseDetailFilters({ service: "x", period: "bad", stage: "drop table", preaudit: "??", form: "a b" })).toEqual({ service: "all", period: "", stage: "", preaudit: "", form: "", secretarial: "" });
  });
});

describe("service and period filters together", () => {
  const both: FilterFacts = {
    services: ["AUDIT", "TAX", "SECRETARIAL"],
    audits: [{ periodEnd: "2025-12-31", stage: "FIELDWORK", preAudit: null, reportAcknowledged: false, mbrsDone: false, hasXbrl: false, open: true, archived: false }],
    taxes: [{ form: "CP204", periodEnd: "2026-12-31", open: true, filed: false, mitrsDone: false }],
  unopened: [],
  };
  const f = (service: string, period: string) => parseDetailFilters({ service, period });
  it("matches the period against the chosen service's jobs only", () => {
    // Only the audit is for 31/12/2025: Tax must not match it through the audit.
    expect(matchesDetail(f("tax", "2025-12-31"), both)).toBe(false);
    expect(matchesDetail(f("audit", "2025-12-31"), both)).toBe(true);
    expect(matchesDetail(f("secretarial", "2025-12-31"), both)).toBe(true);
    // Only the CP204 is for 31/12/2026: Audit and Secretarial must not match it through the tax job.
    expect(matchesDetail(f("audit", "2026-12-31"), both)).toBe(false);
    expect(matchesDetail(f("secretarial", "2026-12-31"), both)).toBe(false);
    expect(matchesDetail(f("tax", "2026-12-31"), both)).toBe(true);
    // All services: either kind of job.
    expect(matchesDetail(f("all", "2025-12-31"), both)).toBe(true);
    expect(matchesDetail(f("all", "2026-12-31"), both)).toBe(true);
  });
});

describe("main return other than Form C", () => {
  it("shows a missing latest Form B as not recorded, and a filed one as complete", () => {
    const base = { services: ["TAX"], entityType: "ENTERPRISE", auditable: false, auditJobs: [], mainForm: "FORM_B", mainFormLabel: "Form B", mainReturnEnd: "2025-12-31" };
    const old = { form: "FORM_B", open: false, mitrsDone: false, filed: true, periodEnd: "2024-12-31" };
    expect(engagementOf({ ...base, taxJobs: [old] }).items.find((i) => i.key === "MAIN_RETURN")).toMatchObject({ status: "NOT_RECORDED" });
    expect(engagementOf({ ...base, taxJobs: [old, { ...old, periodEnd: "2025-12-31" }] }).items.find((i) => i.key === "MAIN_RETURN")).toMatchObject({ status: "COMPLETED" });
    expect(engagementOf({ ...base, taxJobs: [old, { ...old, open: true, filed: false, periodEnd: "2025-12-31" }] }).items.find((i) => i.key === "MAIN_RETURN")).toMatchObject({ status: "OUTSTANDING" });
  });
});

describe("review findings on obligations", () => {
  const sdn = { services: ["AUDIT", "TAX", "SECRETARIAL"], entityType: "SDN_BHD", auditable: true, expectedEnd: "2025-12-31" };
  const key = (r: ReturnType<typeof engagementOf>, k: string) => r.items.find((i) => i.key === k);
  it("MBRS: a finished audit with no MBRS is outstanding", () => {
    const r = engagementOf({ ...sdn, auditJobs: [{ open: false, mbrsDone: false, periodEnd: "2025-12-31", year: 2025 }], taxJobs: [] });
    expect(key(r, "MBRS")).toMatchObject({ status: "OUTSTANDING" });
  });
  it("Form C versus MITRS: a filed Form C is complete and MITRS is what is outstanding", () => {
    const r = engagementOf({ ...sdn, auditJobs: [{ open: false, mbrsDone: true, periodEnd: "2025-12-31", year: 2025 }], taxJobs: [{ form: "FORM_C", open: true, filed: true, mitrsDone: false, periodEnd: "2025-12-31" }] });
    expect(key(r, "FORM_C")).toMatchObject({ status: "COMPLETED" });
    expect(key(r, "MITRS")).toMatchObject({ status: "OUTSTANDING", detail: "1 submission to record" });
  });
});

describe("urgency over every open period", () => {
  it("raises the flag for an older open period (amber; red past its due date) and keeps after-filing steps apart", async () => {
    const { withPeriodUrgency } = await import("./monitor");
    const green = { flag: "green" as const, reasons: [], overdue: false, due30: false, stuck: false, closing: false };
    expect(withPeriodUrgency(green, [{ label: "Audit FYE 31/12/2024", overdue: false }], []).flag).toBe("amber");
    const late = withPeriodUrgency(green, [{ label: "Audit FYE 31/12/2024", overdue: true }], []);
    expect([late.flag, late.overdue]).toEqual(["red", true]);
    expect(late.reasons[0]).toContain("past its due date");
    const after = withPeriodUrgency(green, [], ["MITRS outstanding after Form C filing (31/12/2025)"]);
    expect(after.flag).toBe("amber");
    expect(after.afterFiling).toEqual(["MITRS outstanding after Form C filing (31/12/2025)"]);
    expect(after.reasons).toEqual([]);
  });
});

describe("completed and not-yet-opened periods", () => {
  const f: FilterFacts = {
    services: ["AUDIT", "TAX", "SECRETARIAL"],
    audits: [
      { periodEnd: "2025-06-30", stage: "DESPATCH", preAudit: null, reportAcknowledged: true, mbrsDone: false, hasXbrl: true, open: false, archived: true },
      { periodEnd: "2025-12-31", stage: "IN_PROGRESS", preAudit: null, reportAcknowledged: false, mbrsDone: false, hasXbrl: false, open: true, archived: false },
    ],
    taxes: [{ form: "FORM_C", periodEnd: "2025-06-30", open: false, filed: true, mitrsDone: false }],
    unopened: [{ end: "2026-12-31", audit: true, tax: true }],
  };
  it("finds a finished (archived) audit by its own period", () => {
    expect(matchesDetail(parseDetailFilters({ stage: "COMPLETED", period: "2025-06-30" }), f)).toBe(true);
    expect(matchesDetail(parseDetailFilters({ stage: "COMPLETED", period: "2025-12-31" }), f)).toBe(false);
  });
  it("keeps MBRS owed after the audit is finished visible, for that period only", () => {
    expect(matchesDetail(parseDetailFilters({ secretarial: "mbrs_pending", period: "2025-06-30" }), f)).toBe(true);
    expect(matchesDetail(parseDetailFilters({ secretarial: "mbrs_pending", period: "2025-12-31" }), f)).toBe(false);
  });
  it("lists a period nobody has opened, under Not opened, for its own period", () => {
    expect(matchesDetail(parseDetailFilters({ stage: "NOT_OPENED" }), f)).toBe(true);
    expect(matchesDetail(parseDetailFilters({ stage: "NOT_OPENED", period: "2026-12-31" }), f)).toBe(true);
    expect(matchesDetail(parseDetailFilters({ stage: "NOT_OPENED", period: "2025-06-30" }), f)).toBe(false);
    expect(matchesDetail(parseDetailFilters({ service: "audit", period: "2026-12-31" }), f)).toBe(true);
  });
  it("a filed Form C for one period does not satisfy another period", () => {
    expect(matchesDetail(parseDetailFilters({ form: "FORM_C", period: "2025-06-30" }), f)).toBe(true);
    expect(matchesDetail(parseDetailFilters({ form: "FORM_C", period: "2025-12-31" }), f)).toBe(false);
  });
});
