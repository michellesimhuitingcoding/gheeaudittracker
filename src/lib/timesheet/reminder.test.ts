import { describe, expect, it } from "vitest";
import { expectsDailyTimesheet, missingDays } from "@/lib/timesheet/reminder";

describe("timesheet reminder", () => {
  it("lists the last five working days with nothing logged", () => {
    // Friday 18 December 2026; Tuesday 15 was a holiday.
    const off = new Set(["2026-12-15"]);
    expect(missingDays("2026-12-18", off, new Set(["2026-12-17", "2026-12-11"]), "2026-01-01")).toEqual([
      "2026-12-18",
      "2026-12-16",
      "2026-12-14",
    ]);
  });

  it("ignores days before the person joined, and Partners", () => {
    expect(missingDays("2026-12-18", new Set(), new Set(), "2026-12-17")).toEqual(["2026-12-18", "2026-12-17"]);
    expect(expectsDailyTimesheet("PARTNER")).toBe(false);
    expect(expectsDailyTimesheet("SECRETARIAL")).toBe(false);
    expect(expectsDailyTimesheet("JUNIOR_1")).toBe(true);
  });
});
