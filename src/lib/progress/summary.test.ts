import { describe, expect, it } from "vitest";
import { summarise, waitingStagesFor } from "@/lib/progress/summary";

describe("summarise", () => {
  it("counts jobs by stage, Manager turns and stale jobs", () => {
    const summary = summarise([
      { stage: null, days: 0 },
      { stage: "IN_PROGRESS", days: 7 },
      { stage: "IN_PROGRESS", days: 6 },
      { stage: "MANAGER_REVIEW", days: 21 },
      { stage: "FINAL_REVIEW", days: 1 },
      { stage: "FINALISATION", days: 2 },
      { stage: "PARTNER_REVIEW", days: 3 },
    ]);
    expect(summary.total).toBe(7);
    expect(summary.byStage.get(null)).toBe(1);
    expect(summary.byStage.get("IN_PROGRESS")).toBe(2);
    expect(summary.byStage.get("READY")).toBeUndefined();
    expect(summary.waitingOnYou).toBe(3);
    expect(summary.stale).toBe(2);
  });

  it("handles no jobs", () => {
    expect(summarise([])).toMatchObject({ total: 0, waitingOnYou: 0, stale: 0 });
  });
});

describe("waitingStagesFor", () => {
  it("is stages 5, 8 and 9 for a Manager and stage 6 for a Partner", () => {
    expect(waitingStagesFor("MANAGER")).toEqual(["MANAGER_REVIEW", "FINAL_REVIEW", "FINALISATION"]);
    expect(waitingStagesFor("PARTNER")).toEqual(["PARTNER_REVIEW"]);
    const rows = [
      { stage: "PARTNER_REVIEW", days: 1 },
      { stage: "MANAGER_REVIEW", days: 1 },
    ] as const;
    expect(summarise(rows, waitingStagesFor("PARTNER")).waitingOnYou).toBe(1);
  });
});
