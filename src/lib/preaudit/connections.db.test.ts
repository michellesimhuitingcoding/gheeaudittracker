import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { waitingOnMe } from "@/lib/home/waiting";
import { createAuditJob } from "@/lib/jobs/service";
import { fillAndSubmit, validReview } from "@/lib/preaudit/fixtures";
import { approvePreAudit, delegatePreAuditApproval, ensurePreAudit, readPreAudit, returnToManager, savePreAuditReview, savePreAuditSection, sendToPartner } from "@/lib/preaudit/service";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, jointManager: Person, partner: Person, senior: Person, junior: Person, other: Person;
async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const row = await db.staff.create({ data: { staffId: `PC-${id}`, name, email: `pc-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}
async function company() {
  const client = await db.client.create({ data: { name: `PC Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, partnerId: partner.id, seniorId: senior.id, services: ["AUDIT"], assignedStaff: { create: { staffId: junior.id } } } });
  await db.clientJointManager.create({ data: { clientId: client.id, staffId: jointManager.id, startsOn: new Date("2020-01-01T00:00:00Z"), addedById: manager.id, reason: "Cover" } });
  return client.id;
}
async function jobAtPreAudit(clientId: string, year: number, periodEnd?: string) {
  expect(await createAuditJob(manager, clientId, { year, ...(periodEnd ? { periodEnd } : {}) })).toMatchObject({ ok: true });
  const job = await db.auditJob.findFirstOrThrow({ where: { clientId, year }, orderBy: { createdAt: "desc" } });
  await db.auditJob.update({ where: { id: job.id }, data: { stage: "PRE_AUDIT" } });
  await db.$transaction((tx) => ensurePreAudit(tx, job.id, manager.id));
  return job.id;
}
const mine = async (who: Person, jobId: string) => (await waitingOnMe(who)).find((row) => row.href.includes(jobId));

beforeAll(async () => {
  manager = await staff("MANAGER", "PC Manager");
  jointManager = await staff("MANAGER", "PC Joint");
  partner = await staff("PARTNER", "PC Partner");
  senior = await staff("SENIOR_1", "PC Senior");
  junior = await staff("JUNIOR_1", "PC Junior");
  other = await staff("SENIOR_2", "PC Other");
});

describe("Pre-Audit connections (database)", { timeout: 30_000 }, () => {
  it("puts the job on the list of the actual next person at each step, once, and takes it off the others", async () => {
    const jobId = await jobAtPreAudit(await company(), 2025);
    // Draft: the preparers (person in charge and assistants).
    for (const who of [senior, junior]) expect((await mine(who, jobId))?.stage).toContain("being prepared");
    for (const who of [manager, jointManager, partner, other]) expect(await mine(who, jobId)).toBeUndefined();
    expect((await mine(senior, jobId))?.href).toBe(`/jobs/${jobId}/pre-audit`);
    await fillAndSubmit(senior.id, jobId);
    // Submitted: both Managers (the primary and the joint), nobody else.
    for (const who of [manager, jointManager]) expect((await mine(who, jobId))?.stage).toContain("waiting for manager review");
    for (const who of [senior, junior, partner]) expect(await mine(who, jobId)).toBeUndefined();
    await savePreAuditReview(jointManager.id, jobId, 1, validReview());
    await sendToPartner(jointManager.id, jobId, 1);
    // Sent: the signing Partner.
    expect(await mine(partner, jobId)).toBeDefined();
    for (const who of [manager, jointManager, senior]) expect(await mine(who, jobId)).toBeUndefined();
    // Delegated: only the named Manager, not the Partner and not the other Manager.
    await delegatePreAuditApproval(partner.id, jobId, 1, jointManager.id);
    expect(await mine(jointManager, jobId)).toBeDefined();
    for (const who of [partner, manager]) expect(await mine(who, jobId)).toBeUndefined();
    // Returned to the Manager: the delegation lapses and it goes back to both Managers.
    await returnToManager(partner.id, jobId, 1, "Need more on risk");
    for (const who of [manager, jointManager]) expect(await mine(who, jobId)).toBeDefined();
    expect(await mine(partner, jobId)).toBeUndefined();
  });

  it("sends one notice per person for each step, closes the old turn, and names the exact period when two share a year", async () => {
    const clientId = await company();
    const june = await jobAtPreAudit(clientId, 2026, "2026-06-30");
    const december = await jobAtPreAudit(clientId, 2026, "2026-12-31");
    await fillAndSubmit(senior.id, december);
    const notices = await db.notification.findMany({ where: { jobId: december, kind: "MANAGER_REVIEW", closedAt: null } });
    expect(notices.map((row) => row.recipientId).sort()).toEqual([manager.id, jointManager.id].sort());
    expect(notices.every((row) => row.message.includes("FY 2026 (year end 31/12/2026)"))).toBe(true);
    // The other period's notices say their own year end.
    await fillAndSubmit(senior.id, june);
    const juneNotice = await db.notification.findFirst({ where: { jobId: june, recipientId: manager.id, kind: "MANAGER_REVIEW" } });
    expect(juneNotice?.message).toContain("FY 2026 (year end 30/06/2026)");
    await savePreAuditReview(manager.id, december, 1, validReview());
    await sendToPartner(manager.id, december, 1);
    expect(await db.notification.count({ where: { jobId: december, kind: "MANAGER_REVIEW", closedAt: null } })).toBe(0);
    expect(await db.notification.count({ where: { jobId: december, kind: "PARTNER_REVIEW", closedAt: null, recipientId: partner.id } })).toBe(1);
  });

  it("lets two people edit different sections at once and refuses a stale save of the same section", async () => {
    const jobId = await jobAtPreAudit(await company(), 2025);
    const stampOf = async (section: string) => ((await db.preAuditVersion.findFirstOrThrow({ where: { preAudit: { auditJobId: jobId }, number: 1 } })).content as { stamps: Record<string, string> }).stamps[section] ?? "";
    const seniorOpened = await stampOf("findings");
    const juniorOpened = await stampOf("findings");
    expect(await savePreAuditSection(senior.id, jobId, 1, "findings", { observations: "Senior text" }, seniorOpened)).toMatchObject({ ok: true });
    // The Junior opened the same section before the Senior saved: refused, and nothing is overwritten.
    const stale = await savePreAuditSection(junior.id, jobId, 1, "findings", { observations: "Junior text" }, juniorOpened);
    expect(stale).toMatchObject({ ok: false });
    expect(JSON.stringify(stale)).toContain("Someone else saved this section");
    // A different section is not affected by it.
    expect(await savePreAuditSection(junior.id, jobId, 1, "work", { procedures: "Junior procedures" }, await stampOf("work"))).toMatchObject({ ok: true });
    const content = (await db.preAuditVersion.findFirstOrThrow({ where: { preAudit: { auditJobId: jobId }, number: 1 } })).content as { findings: { observations: string }; work: { procedures: string } };
    expect([content.findings.observations, content.work.procedures]).toEqual(["Senior text", "Junior procedures"]);
    // The same person can save again from the fresh copy.
    expect(await savePreAuditSection(junior.id, jobId, 1, "findings", { observations: "Both" }, await stampOf("findings"))).toMatchObject({ ok: true });
  });

  it("stops approval when the sales, team, counts or documents changed after the Manager reviewed", async () => {
    const clientId = await company();
    const jobId = await jobAtPreAudit(clientId, 2025);
    await fillAndSubmit(senior.id, jobId);
    await savePreAuditReview(manager.id, jobId, 1, validReview());
    await sendToPartner(manager.id, jobId, 1);
    // A count is added to the job after the review.
    await db.auditJob.update({ where: { id: jobId }, data: { needsStockCount: true } });
    const refused = await approvePreAudit(partner.id, jobId, 1, { checklistConfirmed: true });
    expect(refused).toMatchObject({ ok: false });
    expect(JSON.stringify(refused)).toContain("has changed");
    expect((await db.auditJob.findUniqueOrThrow({ where: { id: jobId } })).stage).toBe("PRE_AUDIT");
    // The Manager reviews the changed position again; the new version then approves.
    expect(await returnToManager(partner.id, jobId, 1, "Re-review the stock count change")).toMatchObject({ ok: true });
    expect(await sendToPartner(manager.id, jobId, 2)).toMatchObject({ ok: true });
    expect(await approvePreAudit(partner.id, jobId, 2, { checklistConfirmed: true })).toMatchObject({ ok: true });
  });

  it("adopts a job already at Pre-audit onto the new route and does not honour an old hand-over to the Manager", async () => {
    const clientId = await company();
    expect(await createAuditJob(manager, clientId, { year: 2025 })).toMatchObject({ ok: true });
    const job = await db.auditJob.findFirstOrThrow({ where: { clientId } });
    // As it was before Pre-Audit existed: at Pre-audit, deadline set, an old whole-job delegation, no Pre-Audit record.
    await db.auditJob.update({ where: { id: job.id }, data: { stage: "PRE_AUDIT", preAuditDeadline: new Date("2027-02-01T00:00:00Z"), preAuditDelegatedAt: new Date(), preAuditDelegatedById: partner.id } });
    expect(await db.preAudit.count({ where: { auditJobId: job.id } })).toBe(0);
    const view = await readPreAudit(manager.id, job.id);
    expect(view?.record).toMatchObject({ state: "DRAFT", currentNumber: 1 });
    // The deadline and the old delegation stay as they were, but the old delegation approves nothing.
    const kept = await db.auditJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(kept.preAuditDeadline?.toISOString().slice(0, 10)).toBe("2027-02-01");
    expect(await approvePreAudit(manager.id, job.id, 1, { checklistConfirmed: true })).toMatchObject({ ok: false });
    expect((await mine(senior, job.id))?.stage).toContain("being prepared");
  });

  it("refuses a Manager review saved from an out-of-date copy, and shows the status text for lists", async () => {
    const jobId = await jobAtPreAudit(await company(), 2025);
    await fillAndSubmit(senior.id, jobId);
    const stampOf = async () => (JSON.parse(JSON.stringify((await db.preAuditVersion.findFirstOrThrow({ where: { preAudit: { auditJobId: jobId }, number: 1 } })).review ?? {})) as { stamp?: string }).stamp ?? "";
    const opened = await stampOf();
    expect(await savePreAuditReview(manager.id, jobId, 1, validReview(), opened)).toMatchObject({ ok: true });
    // The joint Manager still holds the copy opened earlier.
    const refused = await savePreAuditReview(jointManager.id, jobId, 1, { ...validReview(), note: "Late" }, opened);
    expect(refused).toMatchObject({ ok: false });
    expect(JSON.stringify(refused)).toContain("Another Manager saved");
    expect(await savePreAuditReview(jointManager.id, jobId, 1, { ...validReview(), note: "Fresh" }, await stampOf())).toMatchObject({ ok: true });
    // A posted stamp inside the values is ignored: the server writes it.
    await savePreAuditReview(manager.id, jobId, 1, { ...validReview(), stamp: "forged" }, await stampOf());
    expect(await stampOf()).not.toBe("forged");
    const { preAuditStatusText } = await import("@/lib/preaudit/next");
    expect(preAuditStatusText({ state: "SUBMITTED", currentNumber: 1, delegatedToId: null, delegatedVersion: null, submitterIds: [], preparerIds: [] })).toBe("Pre-Audit waiting for Manager review");
    expect(preAuditStatusText({ state: "SENT_TO_PARTNER", currentNumber: 2, delegatedToId: "x", delegatedVersion: 2, submitterIds: [], preparerIds: [] }, () => "Joint")).toContain("Joint");
    expect(preAuditStatusText(null)).toBe("Pre-Audit not started");
  });
});
