import { z } from "zod";

// The Pre-Audit form. Pure code: no database, so the screens and the server share the same rules.
// A draft can be saved half empty. Submission has a minimum (Partner decision 21/12/2026); it is not every document received.

export const DOC_CATEGORIES = [
  { key: "managementAccounts", label: "Management accounts" },
  { key: "trialBalance", label: "Trial balance" },
  { key: "generalLedger", label: "General ledger" },
  { key: "bank", label: "Bank statements / reconciliations" },
  { key: "ageing", label: "Receivables / payables ageing" },
  { key: "inventory", label: "Inventory listing" },
  { key: "fixedAssets", label: "Fixed asset register" },
  { key: "loans", label: "Loan statements" },
  { key: "payroll", label: "Payroll records" },
  { key: "secretarial", label: "Secretarial records" },
  { key: "previousFile", label: "Previous audit file" },
] as const;
export type DocKey = (typeof DOC_CATEGORIES)[number]["key"];
export const DOC_KEYS = DOC_CATEGORIES.map((row) => row.key) as DocKey[];

export const DOC_STATUSES = ["NOT_CHECKED", "RECEIVED", "INCOMPLETE", "OUTSTANDING", "NOT_APPLICABLE"] as const;
export type DocStatus = (typeof DOC_STATUSES)[number];
export const DOC_STATUS_LABELS: Record<DocStatus, string> = {
  NOT_CHECKED: "Not checked yet",
  RECEIVED: "Received",
  INCOMPLETE: "Incomplete",
  OUTSTANDING: "Outstanding",
  NOT_APPLICABLE: "Not applicable",
};

export const OPENING_STATES = ["NOT_CHECKED", "AGREES", "DIFFERENCE", "AWAITING"] as const;
export const OPENING_LABELS: Record<(typeof OPENING_STATES)[number], string> = {
  NOT_CHECKED: "Not checked yet",
  AGREES: "Agrees to the prior-year audited figures",
  DIFFERENCE: "There is a difference",
  AWAITING: "Awaiting prior-year evidence",
};
export const READINESS = ["", "READY", "FOLLOW_UP", "BLOCKED"] as const;
export const READINESS_LABELS: Record<(typeof READINESS)[number], string> = {
  "": "Not chosen yet",
  READY: "Ready to start",
  FOLLOW_UP: "Ready, with follow-up that does not block",
  BLOCKED: "Blocked",
};

const text = (max = 2000) => z.string().trim().max(max).default("");
const day = z.string().trim().regex(/^(\d{4}-\d{2}-\d{2})?$/, { error: "Choose a date." }).default("");

const docEntry = z.object({
  status: z.enum(DOC_STATUSES).default("NOT_CHECKED"),
  // For Incomplete or Outstanding: what is missing; for Not applicable: why.
  note: text(),
  followUp: text(),
  evidenceRef: text(300),
  owner: text(100),
});
export type DocEntry = z.infer<typeof docEntry>;

// ---- the Manager's marked checklist (paper checklist of 02/09/2025, ticked items only; added 26/12/2026) ----
// All optional: none of these blocks submission or approval. Tax comparison holds references only, never amounts.
const statement = z.object({ status: z.enum(DOC_STATUSES).default("NOT_CHECKED"), note: text(), evidenceRef: text(300) });
const YES = ["", "YES"] as const;
const confirmation = z.object({ applies: z.enum(["", "YES", "NOT_APPLICABLE"]).default(""), reason: text(), prepared: z.enum(YES).default(""), reply: z.enum(YES).default(""), ref: text(300) });
export const CONFIRMATIONS = [
  { key: "bankNew", label: "Bank confirmation letter, new account (update AXP master data)", refLabel: "Reference, including the AXP master data update" },
  { key: "bankExisting", label: "Bank confirmation letter, existing account", refLabel: "Reference" },
  { key: "hirePurchase", label: "Hire purchase confirmation letter", refLabel: "Reference" },
] as const;
export const TAX_COMPARISON_ROWS = ["Profit before tax", "Estimated income tax", "CP204/CP204A chargeable income", "CP204/CP204A actual tax paid"] as const;
const blankStatement = () => ({ status: "NOT_CHECKED" as const, note: "", evidenceRef: "" });
const blankConfirmation = () => ({ applies: "" as const, reason: "", prepared: "" as const, reply: "" as const, ref: "" });
const checklistSchema = z.object({
  profitLoss: statement.default(blankStatement),
  balanceSheet: statement.default(blankStatement),
  bankNew: confirmation.default(blankConfirmation),
  bankExisting: confirmation.default(blankConfirmation),
  hirePurchase: confirmation.default(blankConfirmation),
  taxSource: text(300),
  taxRef: text(300),
  taxNote: text(),
});
const emptyChecklist = () => checklistSchema.parse({});

const docsShape = Object.fromEntries(DOC_KEYS.map((key) => [key, docEntry.default({ status: "NOT_CHECKED", note: "", followUp: "", evidenceRef: "", owner: "" })])) as Record<DocKey, z.ZodDefault<typeof docEntry>>;

export const contentSchema = z.object({
  // When each section was last saved. A save made from an older copy of the same section is refused; other sections are not affected.
  stamps: z.record(z.string(), z.string()).default({}),
  documents: z.object(docsShape).default(() => emptyContent().documents),
  sales: z.object({
    // Used when the current sales figure is not on the company's own record yet.
    explanation: text(),
    previousYear: text(),
    movements: text(),
    source: text(300),
    sourceDate: day,
  }).default({ explanation: "", previousYear: "", movements: "", source: "", sourceDate: "" }),
  findings: z.object({
    opening: z.enum(OPENING_STATES).default("NOT_CHECKED"),
    openingNote: text(),
    priorIssues: text(),
    observations: text(),
    // Arrangements for the counts this job needs (the job's own stock, cash and PPE flags decide which apply).
    stockCount: text(),
    cashCount: text(),
    ppeSighting: text(),
  }).default({ opening: "NOT_CHECKED", openingNote: "", priorIssues: "", observations: "", stockCount: "", cashCount: "", ppeSighting: "" }),
  work: z.object({
    procedures: text(4000),
    questions: text(),
    evidenceRef: text(300),
    proposedCompletion: day,
    proposedManagerReview: day,
    proposedPartnerReview: day,
    staffFit: text(),
    // Optional. A note only: it changes no budget, timesheet or billing.
    estimatedHours: z.string().trim().regex(/^(\d{1,5}(\.\d{1,2})?)?$/, { error: "Enter hours as a number." }).default(""),
    budgetRef: text(300),
    // Set when a Manager (not the person in charge) entered the technical section for a Junior-only team.
    enteredByManagerId: z.string().default(""),
  }).default({ procedures: "", questions: "", evidenceRef: "", proposedCompletion: "", proposedManagerReview: "", proposedPartnerReview: "", staffFit: "", estimatedHours: "", budgetRef: "", enteredByManagerId: "" }),
  submit: z.object({
    readiness: z.enum(READINESS).default(""),
    reviewerMatters: text(),
    blockers: text(),
  }).default({ readiness: "", reviewerMatters: "", blockers: "" }),
  checklist: checklistSchema.default(emptyChecklist),
});
export type PreAuditContent = z.infer<typeof contentSchema>;
export type Section = "documents" | "sales" | "findings" | "work" | "submit" | "checklist";
export const SECTIONS: readonly Section[] = ["documents", "sales", "findings", "work", "submit", "checklist"];

export function emptyContent(): PreAuditContent {
  const empty = { status: "NOT_CHECKED" as const, note: "", followUp: "", evidenceRef: "", owner: "" };
  return {
    stamps: {},
    documents: Object.fromEntries(DOC_KEYS.map((key) => [key, { ...empty }])) as Record<DocKey, DocEntry>,
    sales: { explanation: "", previousYear: "", movements: "", source: "", sourceDate: "" },
    findings: { opening: "NOT_CHECKED", openingNote: "", priorIssues: "", observations: "", stockCount: "", cashCount: "", ppeSighting: "" },
    work: { procedures: "", questions: "", evidenceRef: "", proposedCompletion: "", proposedManagerReview: "", proposedPartnerReview: "", staffFit: "", estimatedHours: "", budgetRef: "", enteredByManagerId: "" },
    submit: { readiness: "", reviewerMatters: "", blockers: "" },
    checklist: emptyChecklist(),
  };
}

// Reads stored or posted content, filling anything missing. Never throws: a bad value is a form error elsewhere.
export function parseContent(value: unknown): PreAuditContent {
  const parsed = contentSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : emptyContent();
}

// What the submission needs from the job and the company's own record (not from the form).
export type SubmitFacts = { salesRecorded: boolean; needsStockCount: boolean; needsCashCount: boolean; needsPpeSighting: boolean };

// The minimum for submission. Every message names the section so the form can point to it.
export function submissionProblems(content: PreAuditContent, facts: SubmitFacts): { section: Section; message: string }[] {
  const out: { section: Section; message: string }[] = [];
  const add = (section: Section, message: string) => out.push({ section, message });
  for (const { key, label } of DOC_CATEGORIES) {
    const doc = content.documents[key];
    if (doc.status === "NOT_CHECKED") add("documents", `${label}: choose a status.`);
    if ((doc.status === "INCOMPLETE" || doc.status === "OUTSTANDING") && !doc.note) add("documents", `${label}: say what is ${doc.status === "INCOMPLETE" ? "incomplete" : "outstanding"}.`);
    if ((doc.status === "INCOMPLETE" || doc.status === "OUTSTANDING") && !doc.followUp) add("documents", `${label}: say who follows up and when.`);
    if (doc.status === "NOT_APPLICABLE" && !doc.note) add("documents", `${label}: give the reason it is not applicable.`);
  }
  if (!facts.salesRecorded && !content.sales.explanation) add("sales", "Record the current annual sales, or explain why they are not available.");
  if (!content.sales.movements) add("sales", "Describe the significant financial movements against the previous year (write \"None noted\" if there are none).");
  if (!content.sales.previousYear) add("sales", "Add the relevant previous-year information.");
  if (content.findings.opening === "NOT_CHECKED") add("findings", "Say whether the opening balances were checked.");
  if (!content.findings.priorIssues) add("findings", "Record prior-year issues (write \"None noted\" if there are none).");
  if (!content.findings.observations) add("findings", "Record your preliminary findings and risks.");
  if (facts.needsStockCount && !content.findings.stockCount) add("findings", "This job needs a stock count: describe the arrangement.");
  if (facts.needsCashCount && !content.findings.cashCount) add("findings", "This job needs a cash count: describe the arrangement.");
  if (facts.needsPpeSighting && !content.findings.ppeSighting) add("findings", "This job needs a PPE sighting: describe the arrangement.");
  if (!content.work.procedures) add("work", "Describe the proposed audit work.");
  if (!content.work.proposedCompletion || !content.work.proposedManagerReview || !content.work.proposedPartnerReview) add("work", "Propose the completion, Manager review and Partner review dates.");
  if (content.work.proposedCompletion && content.work.proposedManagerReview && content.work.proposedCompletion > content.work.proposedManagerReview) add("work", "The Manager review date cannot be before the completion date.");
  if (content.work.proposedManagerReview && content.work.proposedPartnerReview && content.work.proposedManagerReview > content.work.proposedPartnerReview) add("work", "The Partner review date cannot be before the Manager review date.");
  if (!content.submit.readiness) add("submit", "Choose your readiness recommendation.");
  if (content.submit.readiness === "BLOCKED" && !content.submit.blockers) add("submit", "You marked this Blocked: say what blocks it.");
  if (!content.submit.reviewerMatters) add("submit", "Add the matters for the reviewer's attention (write \"None\" if there are none).");
  return out;
}

// ---- The Manager's review ----
export const REVIEW_YES = ["", "RESOLVED", "UNRESOLVED"] as const;
export const TECHNICAL = ["", "ACCEPTABLE", "AMENDMENTS", "PARTNER_CONSULT"] as const;
export const TECHNICAL_LABELS: Record<(typeof TECHNICAL)[number], string> = { "": "Not chosen yet", ACCEPTABLE: "Acceptable", AMENDMENTS: "Needs amendments", PARTNER_CONSULT: "Needs Partner consultation" };

export const reviewSchema = z.object({
  acceptance: z.enum(REVIEW_YES).default(""),
  independence: z.enum(REVIEW_YES).default(""),
  evidenceRef: text(300),
  materiality: text(500),
  riskResponse: text(),
  technical: z.enum(TECHNICAL).default(""),
  readiness: z.enum(READINESS).default(""),
  // Documents the Manager says must be in hand before work starts.
  blockingDocs: z.array(z.enum(DOC_KEYS as [DocKey, ...DocKey[]])).default([]),
  note: text(),
  // Set by the server at each save. Used to refuse a save made from an out-of-date copy.
  stamp: z.string().default(""),
});
export type PreAuditReview = z.infer<typeof reviewSchema>;
export const emptyReview = (): PreAuditReview => reviewSchema.parse({});
export function parseReview(value: unknown): PreAuditReview {
  const parsed = reviewSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : emptyReview();
}

// What the Manager must have decided before sending to the Partner.
export function reviewProblems(review: PreAuditReview): string[] {
  const out: string[] = [];
  if (!review.acceptance) out.push("Record the engagement acceptance decision.");
  if (!review.independence) out.push("Record the independence decision.");
  if (!review.evidenceRef) out.push("Add the acceptance and independence evidence reference.");
  if (!review.materiality) out.push("Record materiality.");
  if (!review.riskResponse) out.push("Record the risk response.");
  if (!review.technical) out.push("Record the technical review result.");
  if (!review.readiness) out.push("Record readiness.");
  return out;
}

// Why the Partner (or the delegated Manager) cannot approve yet. Empty means no recorded blocker.
export function commencementBlockers(content: PreAuditContent, review: PreAuditReview): string[] {
  const out: string[] = [];
  if (review.acceptance !== "RESOLVED") out.push("Engagement acceptance is not resolved.");
  if (review.independence !== "RESOLVED") out.push("Independence is not resolved.");
  if (review.readiness === "BLOCKED") out.push("The Manager marked readiness as Blocked.");
  if (review.technical === "PARTNER_CONSULT") out.push("The Manager asked for Partner consultation first.");
  for (const key of review.blockingDocs) {
    const doc = content.documents[key];
    if (doc.status !== "RECEIVED" && doc.status !== "NOT_APPLICABLE") out.push(`${DOC_CATEGORIES.find((row) => row.key === key)?.label ?? key} is marked as needed before work starts and is ${DOC_STATUS_LABELS[doc.status].toLowerCase()}.`);
  }
  return out;
}

export const reasonSchema = z.string().trim().min(3, { error: "Give a reason of 3 to 500 characters." }).max(500, { error: "Give a reason of 3 to 500 characters." });

// The six marked management account items. Debtors and creditors share the existing ageing evidence.
export function accountItems(content: PreAuditContent): { label: string; status: DocStatus }[] {
  const { documents, checklist } = content;
  return [
    { label: "Trial balance", status: documents.trialBalance.status },
    { label: "Profit and loss", status: checklist.profitLoss.status },
    { label: "Balance sheet", status: checklist.balanceSheet.status },
    { label: "Bank reconciliations and statements", status: documents.bank.status },
    { label: "Debtors listing", status: documents.ageing.status },
    { label: "Creditors listing", status: documents.ageing.status },
  ];
}
