import { describe, expect, it } from "vitest";
import { briefingLines } from "@/lib/notifications/briefing";

describe("briefingLines", () => {
  it("says when nothing needs action", () => {
    expect(briefingLines({ action: 0, fyi: 0, jobs: null })).toEqual(["Nothing needs your action."]);
  });

  it("counts action items and updates with the right wording", () => {
    expect(briefingLines({ action: 1, fyi: 1, jobs: null })).toEqual(["1 item needs your action.", "1 update to read."]);
    expect(briefingLines({ action: 3, fyi: 2, jobs: null })).toEqual(["3 items need your action.", "2 updates to read."]);
  });

  it("adds the jobs on the viewer's clients, with stuck ones", () => {
    expect(briefingLines({ action: 0, fyi: 0, jobs: { open: 11, stuck: 4 } })[1]).toBe(
      "11 open jobs on your clients, 4 stuck over 14 days.",
    );
    expect(briefingLines({ action: 0, fyi: 0, jobs: { open: 1, stuck: 0 } })[1]).toBe("1 open job on your clients, none stuck.");
  });
});
