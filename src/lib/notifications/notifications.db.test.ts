import { driveToApproval } from "@/lib/preaudit/fixtures";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { recordWork } from "@/lib/checkin/auto";
import { db } from "@/lib/db";
import { isoDate, todayDate } from "@/lib/deadlines";
import { createAuditJob, moveAuditStage } from "@/lib/jobs/service";
import { bulkAssignClients } from "@/lib/clients/bulk";
import { setStaffAway } from "@/lib/away/service";
import {
  markFyiRead,
  markShown,
  openCounts,
  openNotifications,
  raiseNoUpdateAlerts,
  unreadPopups,
} from "@/lib/notifications/service";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, partner: Person, senior: Person, junior: Person;
let clientId: string;

async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const member = await db.staff.create({
    data: { staffId: `N-${id}`, name, email: `n-${id}@example.com`, role, passwordHash: "x" },
  });
  return { id: member.id, role };
}

const move = (actor: Person, jobId: string, fromStage: string, extra: Record<string, unknown> = {}) =>
  moveAuditStage(actor, jobId, { fromStage, progressNote: "Done", hours: "1", nextAction: "Next", ...extra });

const open = (person: Person, kind: string) =>
  db.notification.count({ where: { recipientId: person.id, kind: kind as never, closedAt: null, clientId } });

beforeAll(async () => {
  manager = await staff("MANAGER", "Bell Manager");
  partner = await staff("PARTNER", "Bell Partner");
  senior = await staff("SENIOR_1", "Bell Senior");
  junior = await staff("JUNIOR_1", "Bell Junior");
  const client = await db.client.create({
    data: {
      name: `Miri ${tag()}`,
      entityType: "SDN_BHD",
      fyeDay: 31,
      fyeMonth: 12,
      ownerId: manager.id,
      managerId: manager.id,
      partnerId: partner.id,
      seniorId: senior.id,
      services: ["AUDIT"],
      assignedStaff: { create: { staffId: junior.id } },
    },
  });
  clientId = client.id;
});

describe("notifications (database)", () => {
  it("gives the action only to whoever's turn it is and closes the old one", async () => {
    expect(await createAuditJob(manager, clientId, { year: 2025 })).toMatchObject({ ok: true });
    const job = await db.auditJob.findFirstOrThrow({ where: { clientId, year: 2025 } });
    expect(await open(senior, "YOUR_TURN")).toBe(1);
    expect(await open(junior, "YOUR_TURN")).toBe(0);

    let stage = "";
    for (const next of ["DOCUMENTS_RECEIVED", "PRE_AUDIT", "READY", "IN_PROGRESS"]) {
      // The Pre-Audit is approved through its own page (staff form, Manager review, Partner); staff do the other stages.
      if (stage === "PRE_AUDIT") expect(await driveToApproval({ picId: senior.id, managerId: manager.id, partnerId: partner.id }, job.id)).toMatchObject({ ok: true });
      else expect(await move(senior, job.id, stage)).toMatchObject({ ok: true });
      stage = next;
    }
    expect(await move(senior, job.id, "IN_PROGRESS")).toMatchObject({ ok: true });

    expect(await open(senior, "YOUR_TURN")).toBe(0);
    expect(await open(manager, "MANAGER_REVIEW")).toBe(1);
    expect(await open(manager, "YOUR_TURN")).toBe(0);
    expect(await open(partner, "PARTNER_REVIEW")).toBe(0);
    expect(await open(manager, "STAGE_CHANGED")).toBe(4);

    expect(await move(manager, job.id, "MANAGER_REVIEW", { reviewNote: "OK" })).toMatchObject({ ok: true });
    expect(await open(manager, "MANAGER_REVIEW")).toBe(0);
    expect(await open(partner, "PARTNER_REVIEW")).toBe(1);
  });

  it("groups by client and marks FYI read", async () => {
    const groups = await openNotifications(manager.id, "FYI");
    const group = groups.find((row) => row.clientId === clientId);
    expect(group?.items.length).toBe(4);

    await markFyiRead(manager.id, clientId);
    expect(await open(manager, "STAGE_CHANGED")).toBe(0);
    expect((await openCounts(manager.id)).FYI).toBe(0);
  });

  it("raises one no-update alert per level and clears it on check-in", async () => {
    const job = await db.auditJob.create({
      data: { clientId, year: 2024, createdById: manager.id, createdAt: new Date("2026-01-01T02:00:00Z") },
    });
    const now = new Date("2026-01-25T02:00:00Z");
    await raiseNoUpdateAlerts(now);
    await raiseNoUpdateAlerts(now);
    expect(await db.notification.count({ where: { jobId: job.id, kind: "NO_UPDATE_MANAGER", closedAt: null } })).toBe(1);
    expect(await db.notification.count({ where: { jobId: job.id, kind: "NO_UPDATE_PARTNER", closedAt: null } })).toBe(1);
    expect(
      await db.notification.count({ where: { jobId: job.id, recipientId: partner.id, kind: "NO_UPDATE_PARTNER" } }),
    ).toBe(1);

    await db.$transaction((tx) => recordWork(tx, senior, { auditJobId: job.id }));
    expect(await db.notification.count({ where: { jobId: job.id, closedAt: null } })).toBe(0);
  });
});

describe("new notification kinds (database)", () => {
  async function bareClient() {
    const client = await db.client.create({
      data: {
        name: `Sibu ${tag()}`,
        entityType: "SDN_BHD",
        fyeDay: 31,
        fyeMonth: 12,
        ownerId: manager.id,
        managerId: manager.id,
        partnerId: partner.id,
        services: ["AUDIT"],
      },
    });
    return client.id;
  }
  const openFor = (person: Person, kind: string, forClient: string) =>
    db.notification.findMany({ where: { recipientId: person.id, kind: kind as never, closedAt: null, clientId: forClient } });

  it("tells the Manager when documents arrive with nobody assigned, until staff are assigned", async () => {
    const id = await bareClient();
    const intake = await staff("AUDIT_ADMIN_ASSISTANT", "Bell Intake");
    expect(await createAuditJob(manager, id, { year: 2025 })).toMatchObject({ ok: true });
    const job = await db.auditJob.findFirstOrThrow({ where: { clientId: id } });
    expect(await move(intake, job.id, "")).toMatchObject({ ok: true });

    const docs = await openFor(manager, "DOCS_RECEIVED", id);
    expect(docs).toHaveLength(1);
    expect(docs[0].message).toContain("no staff assigned yet");

    const result = await bulkAssignClients(manager, { clientIds: [id], seniorId: senior.id });
    expect(result).toMatchObject({ ok: true });
    expect(await openFor(manager, "DOCS_RECEIVED", id)).toHaveLength(0);
    expect(await openFor(senior, "JOB_ASSIGNED", id)).toHaveLength(1);
  });

  it("does not tell the person who made the assignment, and answers the senior alone", async () => {
    const id = await bareClient();
    const other = await staff("SENIOR_2", "Bell Senior Two");
    expect(await bulkAssignClients(other, { clientIds: [id], seniorId: other.id })).toMatchObject({ ok: false });
    expect(await bulkAssignClients(manager, { clientIds: [id], seniorId: other.id })).toMatchObject({ ok: true });
    expect(await openFor(other, "JOB_ASSIGNED", id)).toHaveLength(1);
    expect(await openFor(manager, "JOB_ASSIGNED", id)).toHaveLength(0);
  });

  it("warns the Manager when an away person is assigned, and when an assigned person goes away", async () => {
    const away = await staff("SENIOR_1", "Bell Away Senior");
    const admin = await staff("AUDIT_ADMINISTRATIVE", "Bell Admin");
    const day = (offset: number) => new Date(todayDate().getTime() + offset * 86_400_000);
    await db.staff.update({
      where: { id: away.id },
      data: { unavailableFrom: day(-1), unavailableTo: day(3), unavailableReason: "Leave" },
    });
    const first = await bareClient();
    expect(await bulkAssignClients(admin, { clientIds: [first], seniorId: away.id })).toMatchObject({ ok: true });
    const conflicts = await openFor(manager, "AWAY_CONFLICT", first);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].message).toContain("Bell Away Senior is away");

    // Going away later warns the Manager of every client they work on.
    const second = await bareClient();
    const worker = await staff("JUNIOR_2", "Bell Later Junior");
    await db.client.update({ where: { id: second }, data: { assignedStaff: { create: { staffId: worker.id } } } });
    const result = await setStaffAway(admin.id, worker.id, { from: isoDate(day(2)), to: isoDate(day(5)), reason: "Leave" });
    expect(result).toMatchObject({ ok: true });
    expect(await openFor(manager, "AWAY_CONFLICT", second)).toHaveLength(1);
  });

  it("shows each popup once, only to its recipient", async () => {
    const id = await bareClient();
    const watcher = await staff("SENIOR_1", "Bell Watcher");
    expect(await bulkAssignClients(manager, { clientIds: [id], seniorId: watcher.id })).toMatchObject({ ok: true });

    const first = await unreadPopups(watcher.id);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ kind: "JOB_ASSIGNED", title: "New assignment" });
    expect(first[0].message).toContain("you have been assigned to");
    expect(first[0].href).toBe(`/clients/${id}`);

    expect(await markShown(manager.id, [first[0].id])).toBe(0);
    expect(await unreadPopups(watcher.id)).toHaveLength(1);
    expect(await markShown(watcher.id, [first[0].id])).toBe(1);
    expect(await unreadPopups(watcher.id)).toHaveLength(0);
    // Still open for the bell and the Notifications page.
    expect((await openCounts(watcher.id)).FYI).toBeGreaterThan(0);
  });
});
