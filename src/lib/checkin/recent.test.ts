import { describe, expect, it } from "vitest";
import { recentWorkText } from "@/lib/checkin/recent";

describe("recentWorkText", () => {
  const now = new Date("2026-12-16T04:00:00Z");
  it("lists each person once, newest first", () => {
    expect(
      recentWorkText(
        [
          { name: "Ben", date: new Date("2026-12-13") },
          { name: "Chong", date: new Date("2026-12-16") },
          { name: "Ben", date: new Date("2026-12-10") },
          { name: "Aida", date: new Date("2026-12-15") },
        ],
        now,
      ),
    ).toBe("Worked on by Chong today, Aida yesterday, Ben 3 days ago.");
  });
  it("says so when nobody has", () => {
    expect(recentWorkText([], now)).toBe("Nobody has worked on this yet.");
  });
});
