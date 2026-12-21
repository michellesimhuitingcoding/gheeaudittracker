import type { PreAuditState, PreAuditVersionState } from "@/generated/prisma/enums";

export const PRE_AUDIT_STATE_LABELS: Record<PreAuditState, string> = {
  DRAFT: "Being prepared (draft)",
  SUBMITTED: "Waiting for Manager review",
  SENT_TO_PARTNER: "Waiting for the Partner's decision",
  APPROVED: "Approved",
};
export const PRE_AUDIT_VERSION_LABELS: Record<PreAuditVersionState, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Submitted",
  SENT_TO_PARTNER: "Sent to the Partner",
  APPROVED: "Approved",
  RETURNED_TO_PIC: "Returned to the person in charge",
  RETURNED_TO_MANAGER: "Returned to the Manager",
};
