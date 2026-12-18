import { describe, expect, it } from "vitest";
import { briefingLines } from "@/lib/notifications/briefing";

const none = { count: 0, jobId: null };

describe("briefingLines", () => {
  it("lists CP204 reminders waiting for the client's answer", () => {
    expect(briefingLines({ action: 0, fyi: 0, jobs: null, revisions: { count: 1, jobId: "j" } })[1]).toBe(
      "1 CP204 revise reminder needs the client's answer.",
    );
    expect(briefingLines({ action: 0, fyi: 0, jobs: null, revisions: { count: 3, jobId: null } })[1]).toBe(
      "3 CP204 revise reminders need the client's answer.",
    );
  });

  it("says when nothing needs action", () => {
    expect(briefingLines({ action: 0, fyi: 0, jobs: null, revisions: none })).toEqual(["Nothing needs your action."]);
  });

  it("counts action items and updates with the right wording", () => {
    expect(briefingLines({ action: 1, fyi: 1, jobs: null, revisions: none })).toEqual(["1 item needs your action.", "1 update to read."]);
    expect(briefingLines({ action: 3, fyi: 2, jobs: null, revisions: none })).toEqual(["3 items need your action.", "2 updates to read."]);
  });

  it("adds the jobs on the viewer's clients, with stuck ones", () => {
    expect(briefingLines({ action: 0, fyi: 0, jobs: { open: 11, stuck: 4 }, revisions: none })[1]).toBe(
      "11 open jobs on your clients, 4 stuck over 14 days.",
    );
    expect(briefingLines({ action: 0, fyi: 0, jobs: { open: 1, stuck: 0 }, revisions: none })[1]).toBe("1 open job on your clients, none stuck.");
  });
});

describe("briefing notices", () => {
  it("puts a notice from the Master Admin first", () => {
    const lines = briefingLines({ action: 0, fyi: 0, jobs: null, revisions: { count: 0, jobId: null }, notices: ["Office closed Friday"] });
    expect(lines[0]).toBe("Notice: Office closed Friday");
    expect(lines[1]).toBe("Nothing needs your action.");
  });
});
