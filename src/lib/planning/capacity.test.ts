import { describe, expect, it } from "vitest";
import { backlogCount, mixOf } from "@/lib/planning/capacity";

describe("mixOf", () => {
  it("counts dormant and investment holding separately; one company can be both", () => {
    const m = mixOf([
      { dormant: false, investmentHolding: false },
      { dormant: true, investmentHolding: true },
      { dormant: false, investmentHolding: true },
      { dormant: true, investmentHolding: null },
    ]);
    expect(m).toEqual({ companies: 4, dormant: 2, investmentHolding: 2, active: 2 });
  });
  it("counts nothing for nobody", () => {
    expect(mixOf([])).toEqual({ companies: 0, dormant: 0, investmentHolding: 0, active: 0 });
  });
});

describe("backlogCount", () => {
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  it("counts an older open period behind a newer one, not the newest", () => {
    expect(backlogCount([{ clientId: "a", endsOn: d("2025-12-31") }, { clientId: "a", endsOn: d("2026-12-31") }, { clientId: "b", endsOn: d("2025-12-31") }])).toBe(1);
  });
  it("ignores jobs with no period", () => {
    expect(backlogCount([{ clientId: "a", endsOn: null }])).toBe(0);
  });
});
