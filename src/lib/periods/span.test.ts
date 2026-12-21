import { describe, expect, it } from "vitest";
import { spansOf } from "@/lib/periods/span";

const p = (id: string, endsOn: string, startsOn: string | null = null) => ({ id, endsOn, startsOn });
describe("period spans", () => {
  it("reads a normal year from the period before", () => {
    const [a, b] = spansOf([p("a", "2025-12-31"), p("b", "2026-12-31")], null);
    expect(a).toMatchObject({ startsOn: null, months: null, kind: "unknown", startFrom: "unknown" });
    expect(b).toMatchObject({ startsOn: "2026-01-01", months: 12, kind: "normal", startFrom: "previous" });
  });
  it("finds a short period after a change of year end, and the long one before it", () => {
    const [, short, next] = spansOf([p("a", "2025-06-30"), p("b", "2025-12-31"), p("c", "2026-12-31")], null);
    expect(short).toMatchObject({ startsOn: "2025-07-01", months: 6, kind: "short" });
    expect(next).toMatchObject({ months: 12, kind: "normal" });
    const [, long] = spansOf([p("a", "2025-06-30"), p("b", "2026-12-31")], null);
    expect(long).toMatchObject({ startsOn: "2025-07-01", months: 18, kind: "long" });
  });
  it("does not guess across a gap that cannot be one period", () => {
    const [, later] = spansOf([p("a", "2022-12-31"), p("b", "2026-12-31")], null);
    expect(later).toMatchObject({ startsOn: null, months: null, kind: "unknown" });
  });
  it("uses the incorporation date for the first period only when the length is possible", () => {
    expect(spansOf([p("a", "2024-12-31")], "2023-09-15")[0]).toMatchObject({ startsOn: "2023-09-15", months: 15, kind: "long", startFrom: "incorporated" });
    expect(spansOf([p("a", "2024-12-31")], "2015-01-01")[0]).toMatchObject({ startsOn: null, kind: "unknown" });
  });
  it("trusts a recorded start date over the previous period", () => {
    const [, b] = spansOf([p("a", "2025-12-31"), p("b", "2026-06-30", "2026-03-01")], null);
    expect(b).toMatchObject({ startsOn: "2026-03-01", startFrom: "recorded", months: 4, kind: "short" });
  });
});
