import { describe, expect, it } from "vitest";
import type { AuditStage, Role } from "@/generated/prisma/enums";
import { checkStageMove, needsReviewNote, nextStage } from "@/lib/jobs/stages";

const people = { managerId: "mgr", partnerId: "ptr", signingPartnerIds: ["sp"] };
const as = (role: Role, id = "me") => ({ id, role });
const canMove = (role: Role, from: AuditStage | null, id = "me") => checkStageMove(as(role, id), from, people).ok;

describe("nextStage", () => {
  it("walks the 10 stages in order and stops at the end", () => {
    expect(nextStage(null)).toBe("DOCUMENTS_RECEIVED");
    expect(nextStage("IN_PROGRESS")).toBe("MANAGER_REVIEW");
    expect(nextStage("FINAL_REVIEW")).toBe("PRINTING");
    expect(nextStage("FINALISATION")).toBeNull(); // an old stage nothing moves into
    expect(nextStage("PRINTING")).toBe("DESPATCH");
    expect(nextStage("BILL")).toBeNull(); // an old stage nothing moves into
    expect(nextStage("DESPATCH")).toBeNull();
  });
});

describe("checkStageMove", () => {
  it("lets Audit Admin and Junior/Senior start a job, but not others", () => {
    for (const role of ["AUDIT_ADMIN_ASSISTANT", "AUDIT_ADMIN_MANAGER", "JUNIOR_1", "SENIOR_1"] as Role[]) {
      expect(canMove(role, null)).toBe(true);
    }
    for (const role of ["MANAGER", "PARTNER", "ADMIN", "SECRETARIAL"] as Role[]) {
      expect(canMove(role, null)).toBe(false);
    }
  });

  it("gives stages 1, 3, 4 and 7 to Junior/Senior only", () => {
    for (const stage of ["DOCUMENTS_RECEIVED", "READY", "IN_PROGRESS", "CLEAR_REVIEW"] as AuditStage[]) {
      expect(canMove("JUNIOR_1", stage)).toBe(true);
      expect(canMove("SENIOR_1", stage)).toBe(true);
      expect(canMove("AUDIT_ADMIN_ASSISTANT", stage)).toBe(false);
      expect(canMove("MANAGER", stage, "mgr")).toBe(false);
    }
  });

  it("has the Partner or a signing partner sign off the pre-audit; the Manager only after the Partner hands it over", () => {
    expect(canMove("PARTNER", "PRE_AUDIT", "ptr")).toBe(true);
    expect(canMove("PARTNER", "PRE_AUDIT", "sp")).toBe(true);
    expect(canMove("PARTNER", "PRE_AUDIT", "other")).toBe(false);
    // The client's Manager cannot, until the Partner hands this job over.
    expect(canMove("MANAGER", "PRE_AUDIT", "mgr")).toBe(false);
    expect(checkStageMove(as("MANAGER", "mgr"), "PRE_AUDIT", people)).toEqual({
      ok: false,
      reason: "The Partner signs off the pre-audit. The Partner can hand it to the Manager for this job.",
    });
    const handedOver = { ...people, preAuditDelegated: true };
    expect(checkStageMove(as("MANAGER", "mgr"), "PRE_AUDIT", handedOver)).toEqual({ ok: true, to: "READY" });
    expect(checkStageMove(as("MANAGER", "other"), "PRE_AUDIT", handedOver).ok).toBe(false);
    for (const role of ["JUNIOR_1", "SENIOR_1", "AUDIT_ADMIN_ASSISTANT", "ADMIN"] as Role[]) expect(canMove(role, "PRE_AUDIT")).toBe(false);
  });

  it("gives stages 5 and 8 to the client's own Manager", () => {
    // Final review and finalisation are one stage. Only the Manager completes it; the team is then told to send the report for printing.
    for (const stage of ["MANAGER_REVIEW", "FINAL_REVIEW"] as AuditStage[]) {
      expect(canMove("MANAGER", stage, "mgr")).toBe(true);
      expect(canMove("MANAGER", stage, "other")).toBe(false);
      for (const role of ["SENIOR_1", "JUNIOR_1", "PARTNER", "ADMIN"] as Role[]) expect(canMove(role, stage)).toBe(false);
    }
  });

  it("gives stage 6 to the client's Partner or a signing partner", () => {
    expect(canMove("PARTNER", "PARTNER_REVIEW", "ptr")).toBe(true);
    expect(canMove("PARTNER", "PARTNER_REVIEW", "sp")).toBe(true);
    expect(canMove("PARTNER", "PARTNER_REVIEW", "other")).toBe(false);
    expect(canMove("MANAGER", "PARTNER_REVIEW", "mgr")).toBe(false);
  });

  it("explains why a move is blocked", () => {
    expect(checkStageMove(as("JUNIOR_1"), "MANAGER_REVIEW", people)).toEqual({
      ok: false,
      reason: "Only the client's Manager can move this job on from 5. Manager review.",
    });
    expect(checkStageMove(as("MANAGER", "mgr"), "DESPATCH", people)).toEqual({
      ok: false,
      reason: "This audit is at the last stage.",
    });
  });

  it("has no manual move at Printing and billing: Audit Admin and Admin finish their own steps", () => {
    for (const role of ["AUDIT_ADMIN_ASSISTANT", "ADMIN", "SENIOR_1", "MANAGER", "PARTNER"] as Role[]) {
      expect(canMove(role, "PRINTING")).toBe(false);
    }
    expect(checkStageMove(as("ADMIN"), "PRINTING", people)).toEqual({
      ok: false,
      reason: "Audit Admin finishes the printing and Admin the billing. The job moves on when both are done.",
    });
  });

  it("returns the stage the job moves to", () => {
    expect(checkStageMove(as("SENIOR_1"), "IN_PROGRESS", people)).toEqual({ ok: true, to: "MANAGER_REVIEW" });
  });
});

describe("needsReviewNote", () => {
  it("is required only when completing stages 5 and 6", () => {
    expect(needsReviewNote("MANAGER_REVIEW")).toBe(true);
    expect(needsReviewNote("PARTNER_REVIEW")).toBe(true);
    expect(needsReviewNote("IN_PROGRESS")).toBe(false);
    expect(needsReviewNote(null)).toBe(false);
  });
});
