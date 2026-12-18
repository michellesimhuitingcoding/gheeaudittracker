import { describe, expect, it } from "vitest";
import { z } from "zod";
import { todayInMyt } from "@/lib/format";
import { timesheetEntrySchema } from "@/lib/timesheet/schema";

const valid = { date: "2026-01-05", category: "WORK", jobId: "job1", hours: "7.5", note: " Fieldwork " };

function errors(input: unknown) {
  const result = timesheetEntrySchema.safeParse(input);
  return result.success ? {} : z.flattenError(result.error).fieldErrors;
}

describe("timesheet entry", () => {
  it("accepts a work entry", () => {
    expect(timesheetEntrySchema.parse(valid)).toEqual({
      date: new Date("2026-01-05T00:00:00Z"),
      category: "WORK",
      jobId: "job1",
      taxJobId: null,
      clientId: null,
      hours: 7.5,
      includeAllFirm: false,
      aiAssisted: false,
      note: "Fieldwork",
    });
  });

  it("needs a job for work and overtime", () => {
    expect(errors({ ...valid, jobId: "" }).jobId).toEqual(["Choose a job."]);
    expect(errors({ ...valid, category: "OT", jobId: "" }).jobId).toEqual(["Choose a job."]);
  });

  it("never charges Training/CPD to a job", () => {
    expect(timesheetEntrySchema.parse({ ...valid, category: "TRAINING_CPD" }).jobId).toBeNull();
    expect(errors({ ...valid, category: "TRAINING_CPD", jobId: "" })).toEqual({});
  });

  it("rejects zero, over 24 or over-precise hours", () => {
    expect(errors({ ...valid, hours: "0" }).hours).toBeDefined();
    expect(errors({ ...valid, hours: "24.25" }).hours).toBeDefined();
    expect(errors({ ...valid, hours: "1.234" }).hours).toEqual(["Use at most 2 decimal places."]);
  });

  it("rejects invalid and future dates", () => {
    expect(errors({ ...valid, date: "2026-02-30" }).date).toEqual(["Choose a date."]);
    expect(errors({ ...valid, date: "9999-01-01" }).date).toEqual(["You cannot log time for a future date."]);
    expect(errors({ ...valid, date: todayInMyt() })).toEqual({});
  });

  it("rejects an unknown category", () => {
    expect(errors({ ...valid, category: "LEAVE" }).category).toBeDefined();
  });
});

describe("todayInMyt", () => {
  it("uses Malaysia time", () => {
    expect(todayInMyt(new Date("2026-03-01T16:30:00Z"))).toBe("2026-03-02");
    expect(todayInMyt(new Date("2026-03-01T15:30:00Z"))).toBe("2026-03-01");
  });
});

describe("Admin & Internal Ops and the AI-assisted flag", () => {
  const base = { date: "2026-12-01", hours: "1.5", category: "INTERNAL_AI_OPS", note: "Filing & Dispatch — Posted letters" };

  it("needs a work description", () => {
    expect(errors({ ...base, note: "" }).note).toEqual(["Describe what you did."]);
  });

  it("needs no job and never keeps one", () => {
    const parsed = timesheetEntrySchema.parse({ ...base, jobId: "job1" });
    expect(parsed.jobId).toBeNull();
    expect(timesheetEntrySchema.safeParse(base).success).toBe(true);
  });

  it("reads the AI-assisted tick box", () => {
    expect(timesheetEntrySchema.parse({ ...base, aiAssisted: "on" }).aiAssisted).toBe(true);
    expect(timesheetEntrySchema.parse(base).aiAssisted).toBe(false);
  });
});

describe("accounting entry", () => {
  const accounting = { date: "2026-01-05", category: "ACCOUNTING", hours: "2", note: "Bank reconciliation", clientId: "co1", jobId: "job1" };

  it("keeps the company, drops any job, and needs a description", () => {
    const parsed = timesheetEntrySchema.parse(accounting);
    expect(parsed).toMatchObject({ clientId: "co1", jobId: null, taxJobId: null });
    expect(timesheetEntrySchema.parse({ ...accounting, clientId: "" })).toMatchObject({ clientId: null });
    expect(timesheetEntrySchema.safeParse({ ...accounting, note: "" }).success).toBe(false);
  });

  it("ignores a company on any other category", () => {
    expect(timesheetEntrySchema.parse({ ...accounting, category: "TRAINING_CPD", note: "" })).toMatchObject({ clientId: null });
  });
});
