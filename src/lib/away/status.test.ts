import { describe, expect, it } from "vitest";
import { utcDate } from "@/lib/deadlines";
import { awaySchema } from "./schema";
import { availability } from "./status";

const dates = {
  unavailableFrom: utcDate(2026, 12, 20),
  unavailableTo: utcDate(2026, 12, 24),
  unavailableReason: "Annual leave",
};
// Noon in Malaysia on the given December day.
const on = (day: number) => new Date(Date.UTC(2026, 11, day, 4));

describe("availability", () => {
  it("is away on both the first and last day, and in between", () => {
    for (const day of [20, 22, 24]) expect(availability(dates, on(day)).away).toBe(true);
    expect(availability(dates, on(22)).period).toBe("20 Dec – 24 Dec · Annual leave");
  });

  it("shows coming time away without marking them away yet", () => {
    expect(availability(dates, on(19))).toEqual({ away: false, period: "20 Dec – 24 Dec · Annual leave" });
  });

  it("ignores time away that has ended, and no dates at all", () => {
    expect(availability(dates, on(25))).toEqual({ away: false, period: null });
    const none = { unavailableFrom: null, unavailableTo: null, unavailableReason: null };
    expect(availability(none, on(22))).toEqual({ away: false, period: null });
  });
});

describe("awaySchema", () => {
  const schema = awaySchema(utcDate(2026, 12, 15));
  const valid = { from: "2026-12-20", to: "2026-12-24", reason: " Annual leave " };

  it("accepts a range and trims the reason", () => {
    expect(schema.parse(valid).reason).toBe("Annual leave");
  });

  it("rejects a reversed or past range, an impossible date and a blank reason", () => {
    expect(schema.safeParse({ ...valid, to: "2026-12-19" }).success).toBe(false);
    expect(schema.safeParse({ ...valid, from: "2026-12-01", to: "2026-12-14" }).success).toBe(false);
    expect(schema.safeParse({ ...valid, from: "2026-02-30" }).success).toBe(false);
    expect(schema.safeParse({ ...valid, reason: "  " }).success).toBe(false);
  });
});
