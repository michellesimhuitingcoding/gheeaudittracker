import { describe, expect, it } from "vitest";
import { stageChangeSchema } from "@/lib/jobs/schema";
import { taxStageChangeSchema } from "@/lib/tax/schema";

describe("stage move fields are optional", () => {
  it("accepts a move with nothing but the stage", () => {
    expect(stageChangeSchema.parse({ fromStage: "IN_PROGRESS" })).toEqual({
      fromStage: "IN_PROGRESS",
      progressNote: null,
      hours: 0,
      nextAction: null,
      reviewNote: null,
      noReviewPoints: false, rescueReason: null,
    });
    expect(taxStageChangeSchema.parse({ fromStage: "PREPARING", progressNote: "  ", hours: "", nextAction: "" })).toMatchObject({
      progressNote: null,
      hours: 0,
      nextAction: null,
    });
  });

  it("keeps what is typed and still checks the hours", () => {
    expect(stageChangeSchema.parse({ fromStage: "READY", progressNote: " Papers done ", hours: "1.5", nextAction: "Review" })).toMatchObject({
      progressNote: "Papers done",
      hours: 1.5,
      nextAction: "Review",
    });
    for (const hours of ["-1", "abc", "1000", "1.234"]) {
      expect(stageChangeSchema.safeParse({ fromStage: "READY", hours }).success).toBe(false);
    }
  });
});
