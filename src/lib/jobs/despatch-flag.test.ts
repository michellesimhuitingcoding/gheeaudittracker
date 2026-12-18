import { describe, expect, it } from "vitest";
import { despatchPending } from "./despatch-flag";

const base = { despatchedAt: null, noDespatch: false, finishedAt: new Date("2027-01-10T00:00:00Z") };

describe("Despatch not done remark", () => {
  it("shows on a finished audit or tax job with nothing recorded", () => {
    expect(despatchPending({ ...base, kind: "audit", stage: "DESPATCH" })).toBe(true);
    expect(despatchPending({ ...base, kind: "tax", stage: "DONE" })).toBe(true);
    expect(despatchPending({ ...base, kind: "tax", stage: "DESPATCH" })).toBe(true);
  });

  it("is not shown while the job is still in progress", () => {
    expect(despatchPending({ ...base, kind: "audit", stage: "PRINTING" })).toBe(false);
    expect(despatchPending({ ...base, kind: "audit", stage: null })).toBe(false);
    expect(despatchPending({ ...base, kind: "tax", stage: "FILED" })).toBe(false);
    // An audit's Done is not a stage; only its last stage counts.
    expect(despatchPending({ ...base, kind: "audit", stage: "DONE" })).toBe(false);
  });

  it("goes once despatched or marked as nothing to despatch", () => {
    expect(despatchPending({ ...base, kind: "audit", stage: "DESPATCH", despatchedAt: new Date() })).toBe(false);
    expect(despatchPending({ ...base, kind: "tax", stage: "DONE", noDespatch: true })).toBe(false);
  });

  it("leaves jobs finished before the remark started alone", () => {
    expect(despatchPending({ ...base, kind: "audit", stage: "DESPATCH", finishedAt: new Date("2026-12-17T00:00:00Z") })).toBe(false);
    expect(despatchPending({ ...base, kind: "audit", stage: "DESPATCH", finishedAt: new Date("2026-12-18T00:00:00Z") })).toBe(true);
  });
});
