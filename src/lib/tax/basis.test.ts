import { describe, expect, it } from "vitest";
import { basisOf, cp204DueFor, revisionWindowsFor } from "./basis";
import { calculateDueDate, revisionWindows } from "./forms";

describe("basis period and YA", () => {
  it("leaves a normal 12-month period on the same single calculation as calculateDueDate", () => {
    const basis = basisOf("2026-12-31", "2026-01-01", 12, "normal");
    expect(basis).toMatchObject({ ya: 2026, exceptional: false, reasons: [] });
    expect(cp204DueFor(basis)).toBe(calculateDueDate("CP204", "2026-12-31"));
    expect(revisionWindowsFor(basis)).toEqual(revisionWindows("2026-12-31"));
  });
  it("flags a short period, counts from its real start and drops months it does not reach", () => {
    const basis = basisOf("2026-12-31", "2026-07-01", 6, "short");
    expect(basis.exceptional).toBe(true);
    expect(basis.ya).toBe(2026);
    expect(cp204DueFor(basis)).toBe("2026-05-31");
    const windows = revisionWindowsFor(basis);
    expect(windows.map((w) => w.month)).toEqual([6]);
    expect(windows[0].dueOn).toBe("2026-12-15");
  });
  it("flags a long period and counts all three revision months from the real start", () => {
    const basis = basisOf("2027-06-30", "2026-01-01", 18, "long");
    expect(basis.exceptional).toBe(true);
    expect(cp204DueFor(basis)).toBe("2025-12-01");
    expect(revisionWindowsFor(basis).map((w) => w.dueOn)).toEqual(["2026-06-15", "2026-09-15", "2026-11-15"]);
  });
  it("notes an unknown start without flagging it, and keeps the usual dates", () => {
    const basis = basisOf("2026-12-31", null, null, "unknown");
    expect(basis.exceptional).toBe(false);
    expect(basis.reasons).toHaveLength(1);
    expect(cp204DueFor(basis)).toBe(calculateDueDate("CP204", "2026-12-31"));
  });
});
