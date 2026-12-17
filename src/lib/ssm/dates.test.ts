import { describe, expect, it } from "vitest";
import { DEFAULT_SSM_RULES, ssmDue, ssmFilings } from "@/lib/ssm/dates";

describe("SSM dates", () => {
  it("follows the rules set by the Master Admin", () => {
    expect(ssmDue("FINANCIAL_STATEMENTS", "2025-12-31", DEFAULT_SSM_RULES)).toBe("2026-07-30");
    expect(ssmDue("ANNUAL_RETURN", "2026-03-15", DEFAULT_SSM_RULES)).toBe("2026-04-14");
    expect(ssmDue("FINANCIAL_STATEMENTS", "2025-12-31", { ...DEFAULT_SSM_RULES, ssmCircularMonths: 7, ssmLodgeDays: 0 })).toBe("2026-07-31");
  });

  it("offers the last two and the next filing of each kind", () => {
    const list = ssmFilings({ fyeDay: 31, fyeMonth: 12, incorporationDate: new Date("2020-03-15T00:00:00Z") }, "2026-12-17", DEFAULT_SSM_RULES);
    expect(list.filter((row) => row.kind === "FINANCIAL_STATEMENTS").map((row) => row.forDate)).toEqual(["2024-12-31", "2025-12-31", "2026-12-31"]);
    expect(list.filter((row) => row.kind === "ANNUAL_RETURN").map((row) => row.forDate)).toEqual(["2025-03-15", "2026-03-15", "2027-03-15"]);
  });
});
