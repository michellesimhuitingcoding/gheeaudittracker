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
    { periodEnd: "2026-06-30", stage: "PRE_AUDIT", preAudit: "SUBMITTED", reportAcknowledged: false, mbrsDone: false, hasXbrl: false },
    { periodEnd: "2026-12-31", stage: "IN_PROGRESS", preAudit: "APPROVED", reportAcknowledged: false, mbrsDone: false, hasXbrl: false },
  ],
  taxes: [{ form: "CP204", periodEnd: "2026-12-31" }],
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
