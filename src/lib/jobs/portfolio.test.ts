import { describe, expect, it } from "vitest";
import { STUCK_AFTER_DAYS } from "@/lib/jobs/board";
import { parseShow, portfolioFlags } from "@/lib/jobs/portfolio";

const today = new Date("2026-12-27T00:00:00Z");
const job = { stage: "PRE_AUDIT" as const, daysInStage: STUCK_AFTER_DAYS + 1, preAuditDeadline: new Date("2026-12-20T00:00:00Z"), year: 2024, lodgement: "overdue" as const };

describe("a Manager's portfolio counts", () => {
  it("counts stuck, overdue and backlog on open jobs only", () => {
    expect(portfolioFlags(job, [2024], today)).toEqual({ open: true, notStarted: false, stuck: true, overdue: true, verify: false, preAuditLate: true, backlog: true });
    expect(portfolioFlags({ ...job, stage: "DESPATCH" }, [2024], today)).toEqual({ open: false, notStarted: false, stuck: false, overdue: true, verify: false, preAuditLate: false, backlog: false });
    expect(portfolioFlags({ ...job, stage: "IN_PROGRESS", daysInStage: STUCK_AFTER_DAYS }, [], today)).toMatchObject({ stuck: false, preAuditLate: false, backlog: false });
    expect(parseShow("stuck")).toBe("stuck");
    expect(parseShow("other")).toBeUndefined();
  });
});
