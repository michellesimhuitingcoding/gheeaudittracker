import { describe, expect, it } from "vitest";
import { festiveFor } from "@/lib/home/festive";

const holidays = [
  { date: "2026-12-25", name: "Christmas Day" },
  { date: "2027-02-06", name: "Chinese New Year" },
  { date: "2026-12-30", name: "Some other holiday" },
];

describe("festive greeting", () => {
  it("shows nothing until three days before a festival", () => {
    expect(festiveFor(holidays, "2026-12-18")).toBeNull();
    expect(festiveFor(holidays, "2026-12-21")).toBeNull();
  });

  it("counts down, then wishes on the day", () => {
    expect(festiveFor(holidays, "2026-12-22")).toMatchObject({ wish: "Merry Christmas", line: "Christmas Day is in 3 days. Plan your jobs around it." });
    expect(festiveFor(holidays, "2026-12-24")?.line).toBe("Christmas Day is tomorrow. Plan your jobs around it.");
    expect(festiveFor(holidays, "2026-12-25")?.line).toBe("Today is Christmas Day. Enjoy it.");
    expect(festiveFor(holidays, "2026-12-26")).toBeNull();
  });

  it("ignores holidays it has no wish for, and knows the local festivals", () => {
    expect(festiveFor([{ date: "2026-12-30", name: "Some other holiday" }], "2026-12-30")).toBeNull();
    expect(festiveFor([{ date: "2027-06-01", name: "Hari Gawai Dayak" }], "2027-06-01")?.wish).toBe("Selamat Hari Gawai");
    expect(festiveFor([{ date: "2027-03-10", name: "Hari Raya Aidilfitri" }], "2027-03-09")?.wish).toBe("Selamat Hari Raya");
    expect(festiveFor([{ date: "2027-01-01", name: "New Year's Day" }], "2027-01-01")?.wish).toBe("Happy New Year");
    expect(festiveFor([{ date: "2027-02-06", name: "Chinese New Year" }], "2027-02-06")?.wish).toBe("Gong Xi Fa Cai");
  });
});
