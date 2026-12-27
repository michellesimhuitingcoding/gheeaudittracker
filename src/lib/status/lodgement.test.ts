import { describe, expect, it } from "vitest";
import { lodgementStatus } from "@/lib/status/lodgement";

const today = "2026-12-28";
const job = { due: "2026-07-31", stage: "IN_PROGRESS" as string | null, backlog: false, recorded: false };

describe("lodgement status", () => {
  it("tells confirmed overdue from a lodgement that needs checking", () => {
    expect(lodgementStatus(job, today)).toBe("overdue");
    expect(lodgementStatus({ ...job, stage: null }, today)).toBe("overdue");
    expect(lodgementStatus({ ...job, stage: "DESPATCH" }, today)).toBe("verify");
    expect(lodgementStatus({ ...job, backlog: true }, today)).toBe("verify");
    expect(lodgementStatus({ ...job, recorded: true }, today)).toBeNull();
    expect(lodgementStatus({ ...job, due: "2027-01-31" }, today)).toBeNull();
  });
});
