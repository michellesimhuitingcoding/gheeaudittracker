import { describe, expect, it } from "vitest";
import { DOC_CATEGORIES, commencementBlockers, emptyContent, emptyReview, parseContent, reviewProblems, submissionProblems } from "@/lib/preaudit/content";
import { type LiveStaff, type PreAuditPeople, canApprove, canEditForm, canHelpWithWork, canSubmitForm, canViewPreAudit, isLive, submittersOf } from "@/lib/preaudit/permissions";
import { validContent } from "@/lib/preaudit/fixtures";

const facts = { salesRecorded: false, needsStockCount: false, needsCashCount: false, needsPpeSighting: false };
const staff = (id: string, role: LiveStaff["role"]): LiveStaff => ({ id, role, active: true, lockedAt: null, lastDay: null });
const people: PreAuditPeople = { picId: "pic", assistantIds: ["asst"], submitterIds: ["pic"], juniorOnly: false, managerId: "mgr", jointManagerIds: ["jmgr"], partnerId: "ptr", signingPartnerIds: ["sp"] };

describe("Pre-Audit form rules", () => {
  it("has the eleven agreed document categories", () => {
    expect(DOC_CATEGORIES).toHaveLength(11);
  });
  it("lets an empty draft be read and asks for the minimum on submission", () => {
    expect(parseContent(undefined)).toEqual(emptyContent());
    expect(parseContent({ documents: { bank: { status: "NOPE" } } })).toEqual(emptyContent());
    const problems = submissionProblems(emptyContent(), facts).map((row) => row.message);
    expect(problems).toContain("Trial balance: choose a status.");
    expect(problems.some((line) => line.includes("annual sales"))).toBe(true);
    expect(submissionProblems(validContent(), facts)).toEqual([]);
  });
  it("does not need every document received, and never marks one received for the person", () => {
    const content = validContent();
    content.documents.bank = { ...content.documents.bank, status: "OUTSTANDING", note: "Dec missing", followUp: "Client, 15 Jan" };
    expect(submissionProblems(content, facts)).toEqual([]);
    expect(emptyContent().documents.bank.status).toBe("NOT_CHECKED");
  });
  it("checks the milestone order and the count arrangements the job needs", () => {
    const content = validContent();
    content.work.proposedManagerReview = "2027-03-01";
    expect(submissionProblems(content, facts).map((row) => row.message)).toContain("The Manager review date cannot be before the completion date.");
    expect(submissionProblems(validContent(), { ...facts, needsCashCount: true }).map((row) => row.message)).toContain("This job needs a cash count: describe the arrangement.");
  });
  it("blocks approval on unresolved acceptance, independence, Blocked readiness and a marked document that is not in", () => {
    const content = validContent();
    expect(commencementBlockers(content, emptyReview())).toHaveLength(2);
    const review = { ...emptyReview(), acceptance: "RESOLVED" as const, independence: "RESOLVED" as const, blockingDocs: ["loans" as const] };
    expect(commencementBlockers(content, review)).toHaveLength(1);
    expect(commencementBlockers(content, { ...review, readiness: "BLOCKED" })).toHaveLength(2);
    expect(reviewProblems(emptyReview()).length).toBe(7);
  });
});

describe("Pre-Audit permissions", () => {
  it("lets the person in charge and assistants edit, and only the person in charge submit", () => {
    expect(canEditForm(staff("pic", "SENIOR_1"), people)).toBe(true);
    expect(canEditForm(staff("asst", "JUNIOR_1"), people)).toBe(true);
    expect(canEditForm(staff("x", "SENIOR_1"), people)).toBe(false);
    expect(canEditForm(staff("mgr", "MANAGER"), people)).toBe(false);
    expect(canSubmitForm(staff("pic", "SENIOR_1"), people)).toBe(true);
    expect(canSubmitForm(staff("asst", "JUNIOR_1"), people)).toBe(false);
  });
  it("makes the assigned Junior the submitter when there is no Senior, and lets a Manager help with the work only", () => {
    expect(submittersOf({ seniorId: null, assignedStaff: [{ id: "j", role: "JUNIOR_1" }, { id: "a", role: "AUDIT_ADMINISTRATIVE" }] })).toEqual({ submitterIds: ["j"], juniorOnly: true });
    const junior = { ...people, picId: null, juniorOnly: true, submitterIds: ["asst"] };
    expect(canHelpWithWork(staff("mgr", "MANAGER"), junior)).toBe(true);
    expect(canHelpWithWork(staff("jmgr", "MANAGER"), junior)).toBe(true);
    expect(canHelpWithWork(staff("mgr", "MANAGER"), people)).toBe(false);
    expect(canHelpWithWork(staff("other", "MANAGER"), junior)).toBe(false);
  });
  it("lets only a signing Partner, or the Manager named for that version, approve", () => {
    const none = { delegatedToId: null, delegatedVersion: null };
    const named = { delegatedToId: "jmgr", delegatedVersion: 2 };
    expect(canApprove(staff("ptr", "PARTNER"), people, none, 1)).toBe(true);
    expect(canApprove(staff("sp", "PARTNER"), people, none, 1)).toBe(true);
    expect(canApprove(staff("op", "PARTNER"), people, none, 1)).toBe(false);
    expect(canApprove(staff("mgr", "MANAGER"), people, none, 1)).toBe(false);
    expect(canApprove(staff("jmgr", "MANAGER"), people, named, 2)).toBe(true);
    expect(canApprove(staff("jmgr", "MANAGER"), people, named, 3)).toBe(false);
    expect(canApprove(staff("mgr", "MANAGER"), people, named, 2)).toBe(false);
    expect(canApprove(staff("jmgr", "SENIOR_1"), people, named, 2)).toBe(false);
  });
  it("lets any Partner and the Master Admin read it, but no unrelated staff", () => {
    expect(canViewPreAudit(staff("op", "PARTNER"), people)).toBe(true);
    expect(canViewPreAudit(staff("m", "MASTER_ADMIN"), people)).toBe(true);
    expect(canViewPreAudit(staff("other", "SENIOR_1"), people)).toBe(false);
    expect(canViewPreAudit(staff("other", "MANAGER"), people)).toBe(false);
  });
  it("treats deactivated, locked and past-last-day accounts as not live", () => {
    const base = staff("a", "SENIOR_1");
    expect(isLive(base, "2026-12-21")).toBe(true);
    expect(isLive({ ...base, active: false }, "2026-12-21")).toBe(false);
    expect(isLive({ ...base, lockedAt: new Date() }, "2026-12-21")).toBe(false);
    expect(isLive({ ...base, lastDay: new Date("2026-12-20T00:00:00Z") }, "2026-12-21")).toBe(false);
    expect(isLive({ ...base, lastDay: new Date("2026-12-21T00:00:00Z") }, "2026-12-21")).toBe(true);
    expect(isLive(null, "2026-12-21")).toBe(false);
  });
});
