import { describe, expect, it } from "vitest";
import { addMonthsIso, currentPlan, pendingPeriods, plannedLoad, planProblem, previewRow, previewRows, unsuitable, withdrawalEffect, type PlanCompany, type PlanStaff, type SavedPlan } from "@/lib/planning/rollover";
import { periodEnds } from "@/lib/calendar-deadlines";

const TODAY = "2026-12-21";
const H = 18;
const person = (id: string, over: Partial<PlanStaff> = {}): PlanStaff => ({ id, name: id.toUpperCase(), role: "SENIOR_1", active: true, lastDay: null, awayFrom: null, awayTo: null, ...over });
const staff = (...list: PlanStaff[]) => new Map(list.map((p) => [p.id, p]));
const ends = (fyeDay: number, fyeMonth: number, recorded: string[], today = TODAY) => periodEnds({ fyeDay, fyeMonth, periods: recorded }, Number(today.slice(0, 4)) - 3, Number(today.slice(0, 4)) + 4);
const company = (over: Partial<PlanCompany> = {}): PlanCompany => ({
  id: "c", name: "Co", managerIds: ["m"], partnerId: "p", standing: { seniorId: "a", assignedStaffIds: ["j"] }, fyeDay: 31, fyeMonth: 12, incorporationDate: null, applicable: true,
  periodEnds: ends(31, 12, ["2024-12-31", "2025-12-31"]), recordedEnds: ["2024-12-31", "2025-12-31"], earliestRecorded: "2024-12-31", unfinishedEnds: [], ...over,
});
const plan = (over: Partial<SavedPlan> = {}): SavedPlan => ({ id: "p1", periodEnd: "2026-12-31", seniorId: "b", assignedStaffIds: [], note: null, authorisedById: "m", authorisedByName: "M", authorisedAt: "2026-11-01T00:00:00Z", ...over });
const all = staff(person("m", { role: "MANAGER" }), person("a"), person("b"), person("j", { role: "JUNIOR_1" }));
const ofBucket = (c: PlanCompany, plans: string[] = [], today = TODAY) => pendingPeriods(c, plans, today, H).map((p) => `${p.periodEnd}:${p.bucket}`);

describe("three separate groups", () => {
  it("keeps future planning, current unopened and older unopened apart", () => {
    // FY2023 (old, unopened), FY2025 recorded, FY2026 and FY2027 ahead. FY2024 recorded.
    const c = company({ recordedEnds: ["2024-12-31", "2025-12-31"], earliestRecorded: "2022-12-31", periodEnds: ends(31, 12, ["2022-12-31", "2024-12-31", "2025-12-31"]) });
    expect(ofBucket(c)).toEqual(["2022-12-31:HISTORICAL".replace("2022", "2023"), "2026-12-31:FUTURE", "2027-12-31:FUTURE"].filter(Boolean));
  });

  it("limits the future to the planning horizon: 18 months from 21/12/2026 reaches 21/06/2028", () => {
    const c = company();
    expect(ofBucket(c)).toEqual(["2026-12-31:FUTURE", "2027-12-31:FUTURE"]);
    expect(pendingPeriods(c, [], TODAY, 36).map((p) => p.periodEnd)).toContain("2028-12-31");
    expect(pendingPeriods(c, [], TODAY, 1).map((p) => p.periodEnd)).toEqual(["2026-12-31"]);
  });

  it("an ended, unopened year is CURRENT for 12 months, then moves to HISTORICAL; it never disappears", () => {
    const c = company({ recordedEnds: ["2024-12-31"], periodEnds: ends(31, 12, ["2024-12-31"]) });
    expect(ofBucket(c, [], "2026-03-01")).toContain("2025-12-31:CURRENT");
    expect(ofBucket(c, [], "2026-12-31")).toContain("2025-12-31:CURRENT");
    // 13 months after the year end: older group, still listed.
    expect(ofBucket(c, [], "2027-02-01")).toContain("2025-12-31:HISTORICAL");
    expect(ofBucket(c, [], "2028-06-01")).toContain("2025-12-31:HISTORICAL");
    // Past 36 months back it leaves the review window (no manufactured history).
    expect(ofBucket(c, [], "2029-06-01")).not.toContain("2025-12-31:HISTORICAL");
  });

  it("a saved plan never disappears when the calendar year changes", () => {
    const c = company();
    const may = ofBucket(c, ["2026-12-31"], "2026-12-21");
    expect(may).toContain("2026-12-31:FUTURE");
    expect(ofBucket(c, ["2026-12-31"], "2027-01-05")).toContain("2026-12-31:CURRENT");
    // Years later, still unopened and still planned: still listed.
    expect(ofBucket(c, ["2026-12-31"], "2031-01-05")).toContain("2026-12-31:HISTORICAL");
    // Recording the period's team removes it from the list (it is no longer pending).
    expect(ofBucket(company({ recordedEnds: ["2024-12-31", "2025-12-31", "2026-12-31"] }), ["2026-12-31"])).not.toContain("2026-12-31:FUTURE");
  });
});

describe("incorporation date, changed year end and service", () => {
  it("never lists a period that ended before incorporation, and does not invent history before the first recorded period", () => {
    const young = company({ recordedEnds: [], earliestRecorded: null, incorporationDate: "2026-03-10", periodEnds: ends(31, 12, []) });
    expect(ofBucket(young)).toEqual(["2026-12-31:FUTURE", "2027-12-31:FUTURE"]);
    // Incorporation not recorded and nothing recorded: no history beyond the last 12 months.
    const unknown = company({ recordedEnds: [], earliestRecorded: null, incorporationDate: null, periodEnds: ends(31, 12, []) });
    expect(ofBucket(unknown)).toEqual(["2025-12-31:CURRENT", "2026-12-31:FUTURE", "2027-12-31:FUTURE"]);
    // Incorporation recorded long ago: history only 36 months back.
    const old = company({ recordedEnds: [], earliestRecorded: null, incorporationDate: "1998-05-01", periodEnds: ends(31, 12, []) });
    expect(ofBucket(old)[0]).toBe("2023-12-31:HISTORICAL");
    const first = company({ recordedEnds: [], earliestRecorded: null, incorporationDate: "2024-06-01", periodEnds: ends(31, 12, []) });
    expect(ofBucket(first)[0]).toBe("2024-12-31:HISTORICAL");
  });

  it("follows a changed year end: June to December leaves the June periods alone and plans the new one", () => {
    const rec = ["2025-06-30", "2026-06-30"];
    const c = company({ fyeDay: 31, fyeMonth: 12, recordedEnds: rec, earliestRecorded: rec[0], periodEnds: ends(31, 12, rec) });
    // 30/06/2026 recorded; the first new year end is 31/12/2026 (a short period), then 31/12/2027. No duplicate June period.
    expect(ofBucket(c)).toEqual(["2026-12-31:FUTURE", "2027-12-31:FUTURE"]);
  });

  it("keeps a plan whose year end stopped being expected, flagged for a decision, instead of dropping it", () => {
    // The plan was for 30/06/2027; the company has since moved to a December year end.
    const c = company({ fyeMonth: 12 });
    const pending = pendingPeriods(c, ["2027-06-30"], TODAY, H).find((p) => p.periodEnd === "2027-06-30")!;
    expect(pending).toMatchObject({ planOnly: true, bucket: "FUTURE" });
    const row = previewRow(c, [plan({ periodEnd: "2027-06-30" })], all, TODAY, pending);
    expect(row.needsDecision).toBe(true);
    expect(row.flags[0].kind).toBe("PLAN_OFF_CALENDAR");
  });

  it("lists nothing expected for a company with no applicable service, but still shows its plans", () => {
    const c = company({ applicable: false });
    expect(ofBucket(c)).toEqual([]);
    const pending = pendingPeriods(c, ["2026-12-31"], TODAY, H);
    expect(pending).toEqual([{ periodEnd: "2026-12-31", bucket: "FUTURE", planOnly: true }]);
    expect(previewRow(c, [plan()], all, TODAY, pending[0]).flags[0].kind).toBe("NOT_APPLICABLE");
  });

  it("handles 29 February, and 31 August plus 6 months", () => {
    expect(addMonthsIso("2028-08-31", 6)).toBe("2029-02-28");
    expect(addMonthsIso("2027-12-21", 18)).toBe("2029-06-21");
    expect(addMonthsIso("2028-02-29", -12)).toBe("2027-02-28");
    const leap = company({ fyeDay: 29, fyeMonth: 2, recordedEnds: [], earliestRecorded: null, periodEnds: ends(29, 2, []) });
    expect(ofBucket(leap, [], "2027-12-01")).toEqual(expect.arrayContaining(["2028-02-29:FUTURE"]));
    expect(ofBucket(leap, [], "2027-12-01")).toContain("2029-02-28:FUTURE");
  });
});

describe("rollover preview rules", () => {
  const row = (c: PlanCompany, plans: SavedPlan[], s = all) => previewRows([c], plans.map((p) => ({ ...p, clientId: c.id })), s, TODAY, H);
  it("carries the standing team forward with no approval needed, and uses the plan only for its own period", () => {
    const rows = row(company(), [plan()]);
    expect(rows.map((r) => [r.periodEnd, r.source, r.proposed?.seniorId])).toEqual([["2026-12-31", "PLAN", "b"], ["2027-12-31", "CARRY_FORWARD", "a"]]);
    expect(rows.every((r) => !r.needsDecision)).toBe(true);
  });

  it("simulates several years including FYE change and leap year without manual confirmation", () => {
    // Each year the company's team carries forward unless a plan exists, and nothing needs a decision.
    for (const today of ["2026-12-21", "2027-12-21", "2028-12-21", "2029-12-21", "2030-12-21"]) {
      const y = Number(today.slice(0, 4));
      const rec = [`${y - 2}-12-31`, `${y - 1}-12-31`];
      const c = company({ recordedEnds: rec, earliestRecorded: rec[0], periodEnds: ends(31, 12, rec, today) });
      const rows = previewRows([c], [], all, today, H);
      expect(rows.map((r) => r.periodEnd)).toEqual([`${y}-12-31`, `${y + 1}-12-31`]);
      expect(rows.every((r) => r.source === "CARRY_FORWARD" && !r.needsDecision)).toBe(true);
    }
  });

  it("never gives work to an inactive, resigned or leaving person: flags it, leaves them out, chooses no replacement", () => {
    const gone = staff(person("m", { role: "MANAGER" }), person("a", { active: false }), person("j", { role: "JUNIOR_1", active: false }), person("b"));
    const r = row(company(), [], gone)[0];
    expect(r.proposed).toEqual({ seniorId: null, assignedStaffIds: [] });
    expect(r.needsDecision).toBe(true);
    expect(r.flags.map((f) => f.kind).sort()).toEqual(["ASSISTANT_UNSUITABLE", "PIC_UNSUITABLE"]);
    const leaving = staff(person("m", { role: "MANAGER" }), person("a", { lastDay: "2027-01-31" }), person("j", { role: "JUNIOR_1" }));
    expect(row(company(), [], leaving)[0].flags[0].text).toContain("leaving on 31/01/2027");
    expect(unsuitable(person("x", { lastDay: "2027-01-31" }))).toBe("leaving on 31/01/2027");
  });

  it("treats Away as a warning only, and flags a missing person in charge or Manager", () => {
    const away = staff(person("m", { role: "MANAGER" }), person("a", { awayFrom: "2027-01-04", awayTo: "2027-01-15" }), person("j", { role: "JUNIOR_1" }));
    const r = row(company(), [], away)[0];
    expect([r.proposed?.seniorId, r.needsDecision]).toEqual(["a", false]);
    expect(r.flags).toEqual([expect.objectContaining({ kind: "AWAY", blocking: false })]);
    const bare = row(company({ standing: { seniorId: null, assignedStaffIds: [] }, managerIds: [] }), [])[0];
    expect(bare.flags.map((f) => f.kind).sort()).toEqual(["NO_MANAGER", "NO_PIC"]);
  });

  it("history is review only: no proposed team, always listed for a decision, older unfinished periods stay with their team", () => {
    const c = company({ recordedEnds: ["2024-12-31"], earliestRecorded: "2022-12-31", periodEnds: ends(31, 12, ["2022-12-31", "2024-12-31"]), unfinishedEnds: ["2024-12-31"] });
    const hist = row(c, []).find((r) => r.bucket === "HISTORICAL")!;
    expect(hist).toMatchObject({ source: "REVIEW_ONLY", proposed: null, needsDecision: true });
    expect(row(c, []).find((r) => r.periodEnd === "2026-12-31")!.olderUnfinished).toEqual(["2024-12-31"]);
  });
});

describe("plans, versions and withdrawal wording", () => {
  const older = plan({ id: "old", seniorId: "a", authorisedAt: "2026-10-01T00:00:00Z", authorisedByName: "Old Manager" });
  it("the newest plan is current and the one before it becomes effective on withdrawal", () => {
    expect(currentPlan([older, plan()], "2026-12-31")?.id).toBe("p1");
    const r = previewRow(company(), [older, plan()], all, TODAY, { periodEnd: "2026-12-31", bucket: "FUTURE", planOnly: false });
    expect(r.fallback?.id).toBe("old");
    expect(withdrawalEffect(r)).toContain("earlier plan saved by Old Manager on 01/10/2026 becomes effective");
  });
  it("with no earlier plan, withdrawal says the standing team is carried forward", () => {
    const r = previewRow(company(), [plan()], all, TODAY, { periodEnd: "2026-12-31", bucket: "FUTURE", planOnly: false });
    expect(withdrawalEffect(r)).toContain("standing team will be carried forward");
    expect(withdrawalEffect({ ...r, plan: null })).toBe("");
  });
  it("refuses an inactive, leaving or wrong-role person and accepts a suitable team", () => {
    const roles = ["SENIOR_1", "JUNIOR_1"] as never[];
    expect(planProblem({ seniorId: "b", assignedStaffIds: ["j"] }, all, roles, roles)).toBeNull();
    expect(planProblem({ seniorId: "x", assignedStaffIds: [] }, all, roles, roles)).toContain("not found");
    expect(planProblem({ seniorId: "b", assignedStaffIds: [] }, staff(person("b", { active: false })), roles, roles)).toContain("no longer active");
    expect(planProblem({ seniorId: "b", assignedStaffIds: [] }, staff(person("b", { lastDay: "2027-02-01" })), roles, roles)).toContain("leaving on");
    expect(planProblem({ seniorId: "m", assignedStaffIds: [] }, all, roles, roles)).toContain("Junior or Senior");
  });
});

describe("planned load", () => {
  it("counts each company once per person across the horizon, from the future group only", () => {
    const rows = previewRows([company()], [{ ...plan({ seniorId: "b", assignedStaffIds: ["j"] }), clientId: "c" }], all, TODAY, H);
    const load = plannedLoad(rows);
    // FY2026 is planned (b leads, j assists); FY2027 carries the standing team (a leads, j assists).
    expect(load.get("b")).toEqual({ pic: 1, assistant: 0, fromPlan: 1 });
    expect(load.get("a")).toEqual({ pic: 1, assistant: 0, fromPlan: 0 });
    expect(load.get("j")).toEqual({ pic: 0, assistant: 1, fromPlan: 1 });
  });
});
