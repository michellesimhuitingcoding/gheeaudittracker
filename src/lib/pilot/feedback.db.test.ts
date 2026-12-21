import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { cleanPage, feedbackCsv, listFeedback, moduleOf, nonParticipants, setPilotMode, submitFeedback, summarise, updateFeedback } from "@/lib/pilot/feedback";

type P = { id: string; role: Role };
let admin: P, partner: P, manager: P, junior: P, junior2: P, reviewer: P;
async function staff(role: Role): Promise<P> {
  const id = randomUUID().slice(0, 8);
  const r = await db.staff.create({ data: { staffId: `F-${id}`, name: `F ${role} ${id}`, email: `f-${id}@example.com`, role, passwordHash: "x" } });
  return { id: r.id, role };
}
const good = (over: Record<string, unknown> = {}) => ({ clientKey: randomUUID(), page: "/jobs/cmabcdefghijklmnopqrstu1?tab=x", category: "USABILITY", impact: "INCONVENIENT", whatHappened: "The save button was hard to find", expected: "A clear save button", rating: 3, ...over });

beforeAll(async () => {
  [admin, partner, manager, junior, junior2, reviewer] = await Promise.all((["MASTER_ADMIN", "PARTNER", "MANAGER", "JUNIOR_1", "JUNIOR_2", "SENIOR_1"] as Role[]).map(staff));
  await db.pilotFeedback.deleteMany({});
  await db.firmSettings.deleteMany({ where: { id: "pilot" } });
});

describe("pilot feedback centre", () => {
  it("is off by default: nothing can be sent or read, and only the Master Admin can switch it on", async () => {
    expect(await submitFeedback(junior, good())).toMatchObject({ ok: false });
    expect(await listFeedback(admin)).toBeNull();
    expect(await setPilotMode(manager, { enabled: true })).toMatchObject({ ok: false });
    expect(await setPilotMode(partner, { enabled: true })).toMatchObject({ ok: false });
    expect(await db.pilotFeedback.count()).toBe(0);
    expect(await setPilotMode(admin, { enabled: true, reviewerIds: [reviewer.id] })).toMatchObject({ ok: true });
    expect(await db.auditLog.count({ where: { action: "PILOT_MODE_CHANGED", actorId: admin.id } })).toBe(1);
  });

  it("captures tester, role, page (identifiers removed), module and build, and validates every answer", async () => {
    expect(cleanPage("/jobs/cmabcdefghijklmnopqrstu1?tab=x")).toBe("/jobs/:id");
    expect(moduleOf("/tax-jobs/:id")).toBe("Tax jobs");
    for (const bad of [{ category: "NOPE" }, { impact: "" }, { whatHappened: "no" }, { expected: "" }, { rating: 0 }, { rating: 6 }, { rating: 2.5 }, { whatHappened: "x".repeat(1501) }]) {
      expect(await submitFeedback(junior, good(bad))).toMatchObject({ ok: false });
    }
    expect(await db.pilotFeedback.count()).toBe(0);
    expect(await submitFeedback(junior, good())).toEqual({ ok: true, duplicate: false });
    const row = await db.pilotFeedback.findFirstOrThrow({});
    expect(row).toMatchObject({ staffRowId: junior.id, role: "JUNIOR_1", page: "/jobs/:id", module: "Jobs", status: "OPEN", rating: 3 });
    expect(row.testerId).toMatch(/^F-/);
    expect(row.buildVersion.length).toBeGreaterThan(0);
  });

  it("stores a double click or retry once, but allows genuine repeated feedback", async () => {
    const same = good({ whatHappened: "Page was slow to open" });
    expect(await submitFeedback(junior, same)).toMatchObject({ ok: true, duplicate: false });
    expect(await submitFeedback(junior, same)).toMatchObject({ ok: true, duplicate: true }); // same form key
    expect(await submitFeedback(junior, good({ whatHappened: "Page was slow to open" }))).toMatchObject({ ok: true, duplicate: true }); // same words within 5 minutes
    expect(await submitFeedback(junior, { ...same })).toMatchObject({ duplicate: true });
    expect(await submitFeedback(junior2, same)).toMatchObject({ ok: false }); // another person cannot reuse a key
    expect(await submitFeedback(junior, good({ whatHappened: "A different problem on the same page" }))).toMatchObject({ ok: true, duplicate: false });
    const later = new Date(Date.now() + 10 * 60_000);
    expect(await submitFeedback(junior, good({ whatHappened: "Page was slow to open" }), later)).toMatchObject({ ok: true, duplicate: false });
    expect(await db.pilotFeedback.count({ where: { staffRowId: junior.id } })).toBe(4);
  });

  it("shows staff only their own feedback; management and named reviewers see all; others see nothing extra", async () => {
    await submitFeedback(manager, good({ category: "FUNCTIONALITY", impact: "BLOCKED", rating: 1, page: "/clients" }));
    await submitFeedback(junior2, good({ category: "SUGGESTION", impact: "MINOR", rating: 5, page: "/timesheet", whatHappened: "Add a week total" }));
    expect((await listFeedback(junior))!.rows.every((r) => r.staffRowId === junior.id)).toBe(true);
    expect((await listFeedback(junior))!.rows).toHaveLength(4);
    expect((await listFeedback(manager))!.access.view).toBe("OWN");
    expect((await listFeedback(manager))!.rows).toHaveLength(1);
    expect((await listFeedback(admin))!.rows).toHaveLength(6);
    expect((await listFeedback(partner))!.rows).toHaveLength(6);
    expect((await listFeedback(reviewer))!.rows).toHaveLength(6);
    // Reviewer and staff cannot change status or export; the export is refused for staff.
    expect(await updateFeedback(reviewer, (await db.pilotFeedback.findFirstOrThrow({})).id, { status: "RESOLVED", resolutionNote: "x" })).toMatchObject({ ok: false });
    expect(await updateFeedback(junior, (await db.pilotFeedback.findFirstOrThrow({})).id, { status: "RESOLVED", resolutionNote: "x" })).toMatchObject({ ok: false });
    expect(await feedbackCsv(junior)).toBeNull();
    expect(await feedbackCsv(manager)).toBeNull();
    expect(await feedbackCsv(reviewer)).not.toBeNull();
  });

  it("updates status with a note and fix reference, audit-logging the change without the feedback text", async () => {
    const row = await db.pilotFeedback.findFirstOrThrow({ where: { staffRowId: manager.id } });
    expect(await updateFeedback(partner, row.id, { status: "NOPE" })).toMatchObject({ ok: false });
    expect(await updateFeedback(partner, row.id, { status: "RESOLVED", resolutionNote: "" })).toMatchObject({ ok: false });
    expect(await updateFeedback(partner, row.id, { status: "UNDER_REVIEW" })).toMatchObject({ ok: true });
    expect(await updateFeedback(admin, row.id, { status: "RESOLVED", resolutionNote: "Fixed the layout", fixReference: "abc1234" })).toMatchObject({ ok: true });
    expect(await updateFeedback(admin, row.id, { status: "RETESTED", resolutionNote: "Fixed the layout", fixReference: "abc1234" })).toMatchObject({ ok: true });
    expect(await db.pilotFeedback.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ status: "RETESTED", resolutionNote: "Fixed the layout", fixReference: "abc1234", updatedById: admin.id });
    const logs = await db.auditLog.findMany({ where: { action: "PILOT_FEEDBACK_UPDATED", entityId: row.id } });
    expect(logs).toHaveLength(3);
    expect(JSON.stringify(logs)).not.toContain("A clear save button");
  });

  it("filters, calculates ratings, and lists who has not taken part", async () => {
    expect((await listFeedback(admin, { status: "RETESTED" }))!.rows).toHaveLength(1);
    expect((await listFeedback(admin, { category: "SUGGESTION" }))!.rows).toHaveLength(1);
    expect((await listFeedback(admin, { impact: "BLOCKED", module: "Clients" }))!.rows).toHaveLength(1);
    expect((await listFeedback(admin, { module: "Timesheet", status: "OPEN" }))!.rows).toHaveLength(1);
    expect((await listFeedback(admin, { category: "BOGUS" }))!.rows).toHaveLength(6); // an unknown filter value is ignored, never injected
    const sum = summarise((await listFeedback(admin))!.rows);
    expect(sum.total).toBe(6);
    expect(sum.overall).toBe(Math.round(((3 + 3 + 3 + 3 + 1 + 5) / 6) * 100) / 100);
    expect(sum.ratingByModule.find((m) => m.module === "Jobs")).toMatchObject({ average: 3, n: 4 });
    expect(sum.ratingByModule[0]).toMatchObject({ module: "Clients", average: 1 }); // lowest first
    expect(sum.testers.find((t) => t.name === (db.staff && sum.testers[0].name))!.submissions).toBe(4);
    expect(sum.byImpact.find(([k]) => k === "BLOCKED")![1]).toBe(1);
    const missing = (await nonParticipants(admin)).map((m) => m.staffId);
    const code = async (p: P) => (await db.staff.findUniqueOrThrow({ where: { id: p.id }, select: { staffId: true } })).staffId;
    expect(missing).toContain(await code(partner));
    expect(missing).not.toContain(await code(junior2));
    expect(await nonParticipants(junior)).toEqual([]);
  });

  it("exports a private CSV that follows the filter and neutralises spreadsheet formulas", async () => {
    await submitFeedback(junior2, good({ whatHappened: "=HYPERLINK(\"http://x\") with, comma and \"quote\"", category: "FUNCTIONALITY" }));
    const csv = (await feedbackCsv(admin))!;
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toContain("Tester ID");
    expect(lines).toHaveLength(8);
    expect(csv).toContain("\"'=HYPERLINK");
    expect(csv).toContain('""quote""');
    expect((await feedbackCsv(admin, { status: "RETESTED" }))!.trim().split("\r\n")).toHaveLength(2);
  });

  it("switching pilot mode off stops sending and reading, and keeps the records", async () => {
    expect(await setPilotMode(admin, { enabled: false })).toMatchObject({ ok: true });
    expect(await submitFeedback(junior, good({ whatHappened: "Sent after switch off" }))).toMatchObject({ ok: false });
    expect(await listFeedback(admin)).toBeNull();
    expect(await listFeedback(junior)).toBeNull();
    expect(await feedbackCsv(admin)).toBeNull();
    expect(await updateFeedback(admin, (await db.pilotFeedback.findFirstOrThrow({})).id, { status: "OPEN" })).toMatchObject({ ok: false });
    expect(await db.pilotFeedback.count()).toBe(7);
    await setPilotMode(admin, { enabled: true });
    expect((await listFeedback(admin))!.rows).toHaveLength(7);
  });
});
