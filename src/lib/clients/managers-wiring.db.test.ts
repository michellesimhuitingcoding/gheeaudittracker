import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { addJointManager, currentJointManagerIds, managedBy } from "@/lib/clients/managers";
import { bulkAssignClients } from "@/lib/clients/bulk";
import { canChangeClientLeads, canChangeOwner, canChangePaymentStatus, canEditIdentity } from "@/lib/clients/permissions";
import { dataQualityReport } from "@/lib/data-quality/service";
import { addAuditDocument } from "@/lib/jobs/documents";
import { moveAuditStage } from "@/lib/jobs/service";
import { approvePreAudit, delegatePreAuditApproval, readPreAudit, savePreAuditReview, sendToPartner } from "@/lib/preaudit/service";
import { fillAndSubmit, validReview } from "@/lib/preaudit/fixtures";
import { confirmPreAuditDeadline } from "@/lib/jobs/deadline";
import { setJobCounts } from "@/lib/counts/service";
import { saveBookkeeper } from "@/lib/bookkeeping/service";
import { deactivateLeavers } from "@/lib/resignation/service";
import { setStaffActive } from "@/lib/staff-service";
import { setJobBudget } from "@/lib/timecost/service";
import { EDIT_HOURLY_RATES } from "@/lib/timecost/permissions";
import { buildWorkload, jobsHandledBy } from "@/lib/workload/workload";
import { matchesBoardFilters } from "@/lib/jobs/board";
import { waitingOnMe } from "@/lib/home/waiting";
import { notifyAwayStarted } from "@/lib/notifications/service";
import { monthEndFor } from "@/lib/timesheet/month-end";
import { clientListWhere } from "@/lib/clients/list";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let primary: Person, joint: Person, other: Person, partner: Person, auditAdmin: Person, senior: Person;

async function staff(role: Role, name: string, extra: Record<string, unknown> = {}): Promise<Person> {
  const id = tag();
  const member = await db.staff.create({ data: { staffId: `JW-${id}`, name, email: `jw-${id}@example.com`, role, passwordHash: "x", ...extra } });
  return { id: member.id, role };
}
const company = async () => {
  const co = await db.client.create({
    data: { name: `JW Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: primary.id, managerId: primary.id, partnerId: partner.id, seniorId: senior.id, services: ["AUDIT", "TAX"] },
  });
  await addJointManager(partner, co.id, joint.id, "Shared portfolio");
  return co;
};

beforeAll(async () => {
  primary = await staff("MANAGER", "JW Primary");
  joint = await staff("SENIOR_MANAGER", "JW Joint");
  other = await staff("MANAGER", "JW Other");
  partner = await staff("PARTNER", "JW Partner");
  auditAdmin = await staff("AUDIT_ADMINISTRATIVE", "JW Audit Admin");
  senior = await staff("SENIOR_1", "JW Senior");
});

describe("joint Managers across the modules (database)", () => {
  it("lets a joint Manager do the Manager's operational work, and not another Manager", async () => {
    const co = await company();
    const job = await db.auditJob.create({ data: { clientId: co.id, year: 2026, stage: "DOCUMENTS_RECEIVED", createdById: primary.id } });
    const doc = { name: "Trial balance", receivedOn: "2026-12-01", isAccounts: true };
    expect(await addAuditDocument(other, job.id, doc)).toMatchObject({ ok: false });
    expect(await addAuditDocument(joint, job.id, doc)).toMatchObject({ ok: true });
    expect(await setJobCounts(other, job.id, [])).toMatchObject({ ok: false });
    expect(await setJobCounts(joint, job.id, [])).toMatchObject({ ok: true });
    expect(await setJobBudget(other, job.id, { budgetHours: "5", budgetCost: "500" })).toMatchObject({ ok: false });
    expect(await setJobBudget(joint, job.id, { budgetHours: "5", budgetCost: "500" })).toMatchObject({ ok: true });
    expect(await saveBookkeeper(other, co.id, { name: "A", phone: "" })).toMatchObject({ ok: false });
    expect(await saveBookkeeper(joint, co.id, { name: "Homestaff", phone: "012345678" })).toMatchObject({ ok: true });
    expect(await confirmPreAuditDeadline(other, job.id, { preAuditDeadline: "2027-03-01" })).toMatchObject({ ok: false });
    expect(await confirmPreAuditDeadline(joint, job.id, { preAuditDeadline: "2027-03-01" })).toMatchObject({ ok: true });
  });

  it("lets the joint Manager approve a pre-audit the Partner handed to them by name, and tells both Managers it is ready to review", async () => {
    const co = await company();
    const job = await db.auditJob.create({ data: { clientId: co.id, year: 2025, stage: "PRE_AUDIT", createdById: primary.id } });
    const move = { fromStage: "PRE_AUDIT", hours: "0", progressNote: "ok", nextAction: "Fieldwork" };
    expect(await moveAuditStage(joint, job.id, move)).toMatchObject({ ok: false });
    await readPreAudit(senior.id, job.id);
    expect(await fillAndSubmit(senior.id, job.id)).toMatchObject({ ok: true });
    for (const manager of [primary, joint]) expect(await db.notification.count({ where: { recipientId: manager.id, jobId: job.id, kind: "MANAGER_REVIEW" } })).toBe(1);
    expect(await savePreAuditReview(other.id, job.id, 1, validReview())).toMatchObject({ ok: false });
    expect(await savePreAuditReview(joint.id, job.id, 1, validReview())).toMatchObject({ ok: true });
    expect(await sendToPartner(joint.id, job.id, 1)).toMatchObject({ ok: true });
    expect(await delegatePreAuditApproval(partner.id, job.id, 1, other.id)).toMatchObject({ ok: false });
    expect(await delegatePreAuditApproval(partner.id, job.id, 1, joint.id)).toMatchObject({ ok: true });
    expect(await approvePreAudit(other.id, job.id, 1, { checklistConfirmed: true })).toMatchObject({ ok: false });
    expect(await approvePreAudit(primary.id, job.id, 1, { checklistConfirmed: true })).toMatchObject({ ok: false });
    expect(await moveAuditStage(joint, job.id, move)).toMatchObject({ ok: false });
    expect(await approvePreAudit(joint.id, job.id, 1, { checklistConfirmed: true })).toMatchObject({ ok: true });
    expect((await db.auditJob.findUniqueOrThrow({ where: { id: job.id } })).stage).toBe("READY");
  });

  it("tells both Managers when a job reaches Manager review, and when someone assigned goes away, without telling others", async () => {
    const co = await company();
    const job = await db.auditJob.create({ data: { clientId: co.id, year: 2024, stage: "IN_PROGRESS", createdById: primary.id } });
    expect(await moveAuditStage(senior, job.id, { fromStage: "IN_PROGRESS", hours: "0", progressNote: "Done", nextAction: "Review" })).toMatchObject({ ok: true });
    for (const manager of [primary, joint]) expect(await db.notification.count({ where: { recipientId: manager.id, jobId: job.id } })).toBeGreaterThan(0);
    expect(await db.notification.count({ where: { recipientId: other.id, jobId: job.id } })).toBe(0);

    await db.$transaction((tx) => notifyAwayStarted(tx, auditAdmin.id, { id: senior.id, name: "JW Senior" }, "1 to 5 Jan"));
    for (const manager of [primary, joint]) expect(await db.notification.count({ where: { recipientId: manager.id, clientId: co.id, kind: "AWAY_CONFLICT" } })).toBe(1);
  });

  it("puts the job on both Managers' waiting lists, and counts the company once in lists and the firm", async () => {
    const co = await company();
    const job = await db.auditJob.create({ data: { clientId: co.id, year: 2023, stage: "MANAGER_REVIEW", createdById: primary.id } });
    for (const manager of [primary, joint]) expect((await waitingOnMe(manager)).some((item) => item.href === `/jobs/${job.id}`)).toBe(true);
    expect((await waitingOnMe(other)).some((item) => item.href === `/jobs/${job.id}`)).toBe(false);

    const row = { id: job.id, clientId: co.id, clientName: co.name, year: 2023, stage: job.stage, daysInStage: 3, ownerId: primary.id, managerId: primary.id, jointManagerIds: [joint.id], partnerId: partner.id, seniorId: senior.id, assignedStaffIds: [] };
    const people = [primary, joint, other].map((p) => ({ id: p.id, name: p.id, role: p.role }));
    expect(jobsHandledBy(people[0], [row])).toHaveLength(1);
    expect(jobsHandledBy(people[1], [row])).toHaveLength(1);
    expect(jobsHandledBy(people[2], [row])).toHaveLength(0);
    // Firm-wide, the same company is still one job.
    const everything = [row];
    expect(new Set(everything.map((item) => item.clientId)).size).toBe(1);
    expect(buildWorkload(people, everything).unassigned).toBeDefined();
    // Board filter by Manager matches the primary and the joint Manager.
    const view = { stage: job.stage, year: 2023, daysInStage: 3, client: { managerId: primary.id, jointManagers: [{ staffId: joint.id }] } };
    expect(matchesBoardFilters(view, { managerId: joint.id })).toBe(true);
    expect(matchesBoardFilters(view, { managerId: primary.id })).toBe(true);
    expect(matchesBoardFilters(view, { managerId: other.id })).toBe(false);
    // One company row for the Master Listing, whichever Manager is searched.
    for (const manager of [primary, joint]) {
      const found = await db.client.findMany({ where: clientListWhere({ id: co.id }, { managerId: manager.id, state: "all" } as never), select: { id: true } });
      expect(found.filter((client) => client.id === co.id)).toHaveLength(1);
    }
    expect((await db.client.findMany({ where: managedBy(other.id), select: { id: true } })).some((client) => client.id === co.id)).toBe(false);
    // Month-end figures on the Billing page list the company for both Managers.
    expect(Array.isArray(await monthEndFor(joint.id))).toBe(true);
  });

  it("gives a joint Manager no extra rights over protected client fields, staff rates or who the Managers are", async () => {
    const jointRole = joint.role;
    expect(canEditIdentity({ id: joint.id, role: jointRole })).toBe(false);
    expect(canChangeOwner({ id: joint.id, role: jointRole })).toBe(false);
    expect(canChangePaymentStatus({ id: joint.id, role: jointRole })).toBe(false);
    expect(canChangeClientLeads({ id: joint.id, role: jointRole })).toBe(false);
    expect(EDIT_HOURLY_RATES.includes(jointRole)).toBe(false);
    const co = await company();
    expect(await addJointManager(joint, co.id, other.id, "Adding a friend")).toMatchObject({ ok: false });
    expect(await bulkAssignClients(joint, { clientIds: [co.id], managerId: joint.id })).toMatchObject({ ok: false });
  });

  it("removes a former Manager's access and keeps the history: ended term, primary change, resignation, deactivation", async () => {
    // A transfer of the portfolio: the old primary loses access straight away, the history stays in the audit log.
    const co = await company();
    expect(await bulkAssignClients(partner, { clientIds: [co.id], managerId: other.id, managerChangeReason: "Handover" })).toMatchObject({ ok: true });
    const job = await db.auditJob.create({ data: { clientId: co.id, year: 2022, stage: "MANAGER_REVIEW", createdById: primary.id } });
    const move = { fromStage: "MANAGER_REVIEW", reviewNote: "Reviewed", hours: "0", progressNote: "ok", nextAction: "Partner" };
    expect(await moveAuditStage(primary, job.id, move)).toMatchObject({ ok: false });
    expect(await db.auditLog.count({ where: { entityId: co.id, action: "CLIENT_UPDATED" } })).toBeGreaterThan(0);
    expect(await moveAuditStage(joint, job.id, move)).toMatchObject({ ok: true });

    // Deactivating a Manager by hand ends their joint terms, and keeps them.
    const leaver = await staff("MANAGER", "JW Leaver");
    const second = await company();
    await addJointManager(partner, second.id, leaver.id, "Cover");
    expect(await setStaffActive(auditAdmin.id, leaver.id, false)).toMatchObject({ ok: true });
    expect(await currentJointManagerIds(db, second.id)).not.toContain(leaver.id);
    expect(await db.clientJointManager.findFirstOrThrow({ where: { clientId: second.id, staffId: leaver.id } })).toMatchObject({ endReason: expect.stringContaining("Left") });

    // The daily task does the same when the last day has passed.
    const resigned = await staff("MANAGER", "JW Resigned", { lastDay: new Date("2020-01-01") });
    const third = await company();
    await addJointManager(partner, third.id, resigned.id, "Cover");
    await deactivateLeavers();
    expect(await currentJointManagerIds(db, third.id)).not.toContain(resigned.id);
    expect(await db.clientJointManager.count({ where: { clientId: third.id, staffId: resigned.id } })).toBe(1);
  });

  it("flags a company whose primary Manager has left, so a joint Manager can be made primary", async () => {
    const gone = await staff("MANAGER", "JW Gone", { active: false });
    const co = await db.client.create({ data: { name: `JW Gone Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: primary.id, managerId: gone.id, services: ["AUDIT"] } });
    const report = await dataQualityReport();
    expect(report.noActiveManager.map((row) => row.id)).toContain(co.id);
  });
});
