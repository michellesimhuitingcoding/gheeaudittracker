import { describe, expect, it } from "vitest";
import { frequentNotes } from "@/lib/timesheet/frequent";

const at = (day: number) => new Date(Date.UTC(2026, 11, day));

describe("frequentNotes", () => {
  it("counts notes ignoring case and spacing, most used first, per category", () => {
    const result = frequentNotes([
      { category: "WORK", note: "Fieldwork", createdAt: at(1) },
      { category: "WORK", note: " fieldwork ", createdAt: at(2) },
      { category: "WORK", note: "Review", createdAt: at(3) },
      { category: "OT", note: "Review", createdAt: at(4) },
      { category: "WORK", note: null, createdAt: at(5) },
    ]);
    expect(result.WORK).toEqual(["fieldwork", "Review"]);
    expect(result.OT).toEqual(["Review"]);
  });

  it("breaks ties by the most recent use and stops at six", () => {
    const entries = Array.from({ length: 8 }, (_, i) => ({
      category: "INTERNAL_AI_OPS" as const,
      note: `Task ${i}`,
      createdAt: at(i + 1),
    }));
    const list = frequentNotes(entries).INTERNAL_AI_OPS!;
    expect(list).toHaveLength(6);
    expect(list[0]).toBe("Task 7");
  });
});
