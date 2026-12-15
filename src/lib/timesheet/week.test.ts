import { describe, expect, it } from "vitest";
import { addHours, shiftDate, weekDays, weekStart } from "@/lib/timesheet/week";

describe("week helpers", () => {
  it("finds the Monday of any day", () => {
    expect(weekStart("2026-12-16")).toBe("2026-12-14"); // Wednesday
    expect(weekStart("2026-12-14")).toBe("2026-12-14"); // Monday
    expect(weekStart("2026-12-20")).toBe("2026-12-14"); // Sunday
  });

  it("lists Monday to Saturday, with Sunday only when asked", () => {
    expect(weekDays("2026-12-14", false).map((day) => day.name)).toEqual([
      "Mon",
      "Tue",
      "Wed",
      "Thu",
      "Fri",
      "Sat",
    ]);
    expect(weekDays("2026-12-14", true)).toHaveLength(7);
    expect(weekDays("2026-12-14", true)[6].date).toBe("2026-12-20");
  });

  it("shifts across month ends and adds hours exactly", () => {
    expect(shiftDate("2026-12-31", 1)).toBe("2027-01-01");
    expect(addHours(0.1, 0.2)).toBe(0.3);
  });
});
