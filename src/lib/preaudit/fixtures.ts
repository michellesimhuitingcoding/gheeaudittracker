import { DOC_KEYS, type PreAuditContent, type PreAuditReview, emptyContent } from "@/lib/preaudit/content";
import { approvePreAudit, savePreAuditReview, savePreAuditSection, sendToPartner, submitPreAudit } from "@/lib/preaudit/service";

// Test helpers: a form that meets the submission minimum, and the whole route to approval.
export function validContent(): PreAuditContent {
  const content = emptyContent();
  for (const key of DOC_KEYS) content.documents[key] = { ...content.documents[key], status: "RECEIVED" };
  content.documents.inventory = { status: "NOT_APPLICABLE", note: "No stock held", followUp: "", evidenceRef: "", owner: "" };
  content.documents.loans = { status: "OUTSTANDING", note: "December statement missing", followUp: "Client to send by 15 Jan", evidenceRef: "", owner: "Client" };
  content.sales = { explanation: "Sales not yet recorded: management accounts pending", previousYear: "FY prior: RM 1.2m", movements: "Revenue up 8%", source: "Management accounts", sourceDate: "" };
  content.findings = { ...content.findings, opening: "AGREES", priorIssues: "None noted", observations: "No unusual risks noted yet", stockCount: "", cashCount: "", ppeSighting: "" };
  content.work = { ...content.work, procedures: "Standard procedures with analytical review", proposedCompletion: "2027-03-15", proposedManagerReview: "2027-03-25", proposedPartnerReview: "2027-04-05" };
  content.submit = { readiness: "READY", reviewerMatters: "None", blockers: "" };
  return content;
}

export const validReview = (): PreAuditReview => ({ acceptance: "RESOLVED", independence: "RESOLVED", evidenceRef: "ABOT-123", materiality: "RM 50,000", riskResponse: "Standard approach", technical: "ACCEPTABLE", readiness: "READY", blockingDocs: [], note: "", stamp: "" });

export async function fillAndSubmit(picId: string, jobId: string, version = 1, content: PreAuditContent = validContent()) {
  for (const section of ["documents", "sales", "findings", "work", "submit"] as const) {
    const saved = await savePreAuditSection(picId, jobId, version, section, content[section]);
    if (!saved.ok) return saved;
  }
  return submitPreAudit(picId, jobId, version);
}

// PIC submits, Manager reviews and sends, signing Partner approves. Returns the approval result.
export async function driveToApproval(people: { picId: string; managerId: string; partnerId: string }, jobId: string) {
  const submitted = await fillAndSubmit(people.picId, jobId);
  if (!submitted.ok) return submitted;
  const reviewed = await savePreAuditReview(people.managerId, jobId, 1, validReview());
  if (!reviewed.ok) return reviewed;
  const sent = await sendToPartner(people.managerId, jobId, 1);
  if (!sent.ok) return sent;
  return approvePreAudit(people.partnerId, jobId, 1, { checklistConfirmed: true });
}
