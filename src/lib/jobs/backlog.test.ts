import { describe, expect, it } from "vitest";
import { backlogYears } from "@/lib/jobs/backlog";

const december = { fyeDay: 31, fyeMonth: 12 };
const job = (year: number, stage: "IN_PROGRESS" | "PRINTING" = "IN_PROGRESS") => ({ year, stage });

describe("backlog years", () => {
  it("lists unfinished years older than the latest year end passed", () => {
    expect(backlogYears(december, [job(2025), job(2023), job(2022)], "2026-12-17")).toEqual([2022, 2023]);
    expect(backlogYears(december, [job(2025)], "2027-01-01")).toEqual([2025]);
  });

  it("ignores years already at printing or completed", () => {
    expect(backlogYears(december, [job(2022, "PRINTING")], "2026-12-17")).toEqual([]);
  });
});
