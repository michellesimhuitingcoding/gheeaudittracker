import { describe, expect, it } from "vitest";
import { taxQuietDays } from "@/lib/tax/quiet";

const today = "2026-12-16";

describe("quiet tax jobs", () => {
  it("flags a job with no activity for 14 days once the due date is within 60 days", () => {
    const job = { stage: "PREPARING" as const, dueDate: "2027-01-31" };
    expect(taxQuietDays(job, "2026-12-02", today)).toBe(14);
    expect(taxQuietDays(job, "2026-12-03", today)).toBeNull();
    expect(taxQuietDays({ ...job, dueDate: "2026-12-01" }, "2026-11-01", today)).toBe(45); // overdue still counts
  });

  it("leaves a far-off due date, no due date, and jobs waiting on the client alone", () => {
    expect(taxQuietDays({ stage: "PREPARING", dueDate: "2027-06-30" }, "2026-10-01", today)).toBeNull();
    expect(taxQuietDays({ stage: "PREPARING", dueDate: null }, "2026-10-01", today)).toBeNull();
    expect(taxQuietDays({ stage: "DOCS_IN", dueDate: "2027-01-31" }, "2026-10-01", today)).toBeNull();
    expect(taxQuietDays({ stage: "CLIENT_OK", dueDate: "2027-01-31" }, "2026-10-01", today)).toBeNull();
    expect(taxQuietDays({ stage: "FILED", dueDate: "2027-01-31" }, "2026-10-01", today)).toBeNull();
    expect(taxQuietDays({ stage: "MANAGER_REVIEW", dueDate: "2027-01-31" }, "2026-10-01", today)).toBe(76);
  });
});
