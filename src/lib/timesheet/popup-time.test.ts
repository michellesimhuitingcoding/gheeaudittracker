import { describe, expect, it } from "vitest";
import { minutesInMyt, timesheetPopupDue } from "./popup-time";

// 4.29pm and 4.30pm in Malaysia on Monday 14 December 2026 (UTC+8).
const at429 = new Date("2026-12-14T08:29:00Z");
const at430 = new Date("2026-12-14T08:30:00Z");

describe("4.30pm timesheet pop-up", () => {
  it("reads Malaysia time", () => {
    expect(minutesInMyt(at430)).toBe(16 * 60 + 30);
    expect(minutesInMyt(new Date("2026-12-14T16:30:00Z"))).toBe(0 * 60 + 30);
  });

  it("is due from 4.30pm when today has nothing logged", () => {
    expect(timesheetPopupDue(at429, ["2026-12-14"])).toBe(false);
    expect(timesheetPopupDue(at430, ["2026-12-14"])).toBe(true);
    expect(timesheetPopupDue(new Date("2026-12-14T14:00:00Z"), ["2026-12-14"])).toBe(true);
  });

  it("is not due when today is logged, off, or only an earlier day is missing", () => {
    expect(timesheetPopupDue(at430, [])).toBe(false);
    expect(timesheetPopupDue(at430, ["2026-12-11"])).toBe(false);
  });
});
