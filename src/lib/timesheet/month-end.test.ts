import { describe, expect, it } from "vitest";
import { monthEndStatus } from "./month-end";

describe("month end status", () => {
  it("compares hours with the budget", () => {
    expect(monthEndStatus(10, null)).toBe("no-budget");
    expect(monthEndStatus(10, 0)).toBe("no-budget");
    expect(monthEndStatus(101, 100)).toBe("over");
    expect(monthEndStatus(100, 100)).toBe("near");
    expect(monthEndStatus(90, 100)).toBe("near");
    expect(monthEndStatus(89.9, 100)).toBe("ok");
  });
});
