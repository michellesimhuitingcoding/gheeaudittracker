import { describe, expect, it } from "vitest";
import { nextTaxDue } from "@/lib/tax/summary";

const d = (value: string) => new Date(`${value}T00:00:00Z`);

describe("nextTaxDue", () => {
  it("has nothing to show without open tax jobs", () => {
    expect(nextTaxDue([], "2026-12-16")).toBeNull();
  });

  it("picks the job due soonest and counts the rest", () => {
    const next = nextTaxDue(
      [
        { form: "FORM_E", title: "", dueDate: d("2027-04-30") },
        { form: "FORM_C", title: "", dueDate: d("2027-01-31") },
        { form: "CP204A", title: "", dueDate: null },
      ],
      "2026-12-16",
    );
    expect(next).toMatchObject({ name: "Form C", text: "46 days left", tone: "cobalt", more: 2 });
  });

  it("says when a job is overdue, due today, or has no date yet", () => {
    expect(nextTaxDue([{ form: "FORM_B", title: "", dueDate: d("2026-12-10") }], "2026-12-16")).toMatchObject({
      text: "6 days overdue",
      tone: "alert",
    });
    expect(nextTaxDue([{ form: "FORM_B", title: "", dueDate: d("2026-12-16") }], "2026-12-16")?.text).toBe("due today");
    expect(nextTaxDue([{ form: "OTHER", title: "Tax audit", dueDate: null }], "2026-12-16")).toMatchObject({
      name: "Other tax service: Tax audit",
      text: "No due date",
      tone: "muted",
    });
  });
});
