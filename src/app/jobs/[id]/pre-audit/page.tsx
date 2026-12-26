import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { Card, StatusPill, inputClass, labelClass } from "@/components/ui";
import { withJoint } from "@/lib/clients/manager-of";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { todayInMyt, formatDateTime } from "@/lib/format";
import { formatDate } from "@/lib/deadlines";
import { auditPeriodEnd } from "@/lib/periods/dates";
import { ambiguousYears, fyLabel } from "@/lib/periods/label";
import {
  DOC_CATEGORIES,
  DOC_STATUSES,
  DOC_STATUS_LABELS,
  OPENING_LABELS,
  OPENING_STATES,
  READINESS,
  READINESS_LABELS,
  TECHNICAL,
  TECHNICAL_LABELS,
  commencementBlockers,
  parseContent,
  parseReview,
  reviewProblems,
  submissionProblems,
  type PreAuditContent,
  type PreAuditReview,
} from "@/lib/preaudit/content";
import { availability } from "@/lib/away/status";
import { PRE_AUDIT_STATE_LABELS, PRE_AUDIT_VERSION_LABELS } from "@/lib/preaudit/labels";
import { canApprove, canEditForm, canHelpWithWork, canSubmitForm, canViewPreAudit, isDelegateFor, isLive, isReviewingManager, isSigningPartner } from "@/lib/preaudit/permissions";
import { readPreAudit } from "@/lib/preaudit/service";
import { PreAuditFinancials } from "../pre-audit-financials";
import {
  approveAction,
  delegateAction,
  returnToManagerAction,
  returnToPicAction,
  saveReviewAction,
  savePreAuditSectionAction,
  sendToPartnerAction,
  submitPreAuditAction,
} from "./actions";
import { ChecklistFields } from "./checklist";
import { DecisionForm, SectionForm } from "./forms";
import { PreAuditSummary } from "./summary";

export const metadata: Metadata = { title: "Pre-Audit" };

const SCREENS = [
  { id: "client", label: "1 Client" },
  { id: "documents", label: "2 Documents" },
  { id: "findings", label: "3 Findings" },
  { id: "work", label: "4 Audit work" },
  { id: "review", label: "5 Review" },
] as const;
type Screen = (typeof SCREENS)[number]["id"];

const ymd = (value: string) => (value ? value.split("-").reverse().join("/") : "Not set");

function Area({ name, label, value, rows = 3, readOnly }: { name: string; label: string; value: string; rows?: number; readOnly: boolean }) {
  return (
    <label className={labelClass}>
      {label}
      <textarea name={name} defaultValue={value} rows={rows} readOnly={readOnly} className={inputClass} />
    </label>
  );
}
function Line({ name, label, value, type = "text", readOnly }: { name: string; label: string; value: string; type?: string; readOnly: boolean }) {
  return (
    <label className={labelClass}>
      {label}
      <input name={name} type={type} defaultValue={value} readOnly={readOnly} className={inputClass} />
    </label>
  );
}
function Pick({ name, label, value, options, readOnly }: { name: string; label: string; value: string; options: readonly (readonly [string, string])[]; readOnly: boolean }) {
  return (
    <label className={labelClass}>
      {label}
      <select name={name} defaultValue={value} disabled={readOnly} className={inputClass}>
        {options.map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}
const Fact = ({ label, value }: { label: string; value: string | null | undefined }) => (
  <div className="flex flex-col gap-0.5">
    <dt className="text-xs font-semibold uppercase tracking-wide text-navy/70">{label}</dt>
    <dd className="text-sm text-navy">{value || "Not recorded"}</dd>
  </div>
);

async function PreAuditDetails({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const viewer = await requireStaff();
  const { id } = await params;
  const raw = (await searchParams).s;
  const screen: Screen = SCREENS.some((row) => row.id === raw) ? (raw as Screen) : "client";

  const view = await readPreAudit(viewer.id, id);
  if (!view) notFound();
  const { job, people, record, names, periodEnd, salesRecorded } = view;
  const me = await db.staff.findUnique({ where: { id: viewer.id }, select: { id: true, role: true, active: true, lockedAt: true, lastDay: true } });
  if (!me || !isLive(me, todayInMyt()) || !canViewPreAudit(me, people)) return <NoPermission />;

  const name = (staffId: string | null | undefined) => (staffId ? names.get(staffId) ?? "Unknown" : "Not assigned");
  const ambiguous = await ambiguousYears();
  const period = job.periodId ? await db.financialPeriod.findUnique({ where: { id: job.periodId }, select: { endsOn: true } }) : null;
  const fy = fyLabel({ clientId: job.clientId, year: job.year, period }, ambiguous);
  const head = record?.versions.find((row) => row.number === record.currentNumber) ?? null;
  const content = parseContent(head?.content);
  const review = parseReview(head?.review);
  const editing = !!head && head.state === "DRAFT" && job.stage === "PRE_AUDIT";
  const mayEdit = editing && canEditForm(me, people);
  const mayHelp = editing && canHelpWithWork(me, people);
  const maySubmit = editing && canSubmitForm(me, people);
  const reviewing = !!head && head.state === "SUBMITTED" && job.stage === "PRE_AUDIT" && isReviewingManager(me, people);
  const deciding = !!head && head.state === "SENT_TO_PARTNER" && job.stage === "PRE_AUDIT";
  const partner = deciding && isSigningPartner(me, people);
  const delegate = !!record && !!head && deciding && isDelegateFor(me, people, record, head.number);
  const problems = head ? submissionProblems(content, { salesRecorded, needsStockCount: job.needsStockCount, needsCashCount: job.needsCashCount, needsPpeSighting: job.needsPpeSighting }) : [];
  const blockers = head ? commencementBlockers(content, review) : [];
  const canDecide = !!head && canApprove(me, people, record!, head.number) && deciding;

  // Away warning: shown to the people who are waiting on, or deciding about, this Pre-Audit.
  const watchers = reviewing || deciding || isReviewingManager(me, people) || me.role === "PARTNER";
  const awayRows = watchers
    ? await db.staff.findMany({ where: { id: { in: [people.picId, ...people.submitterIds, record?.delegatedToId].filter((x): x is string => !!x) } }, select: { id: true, name: true, unavailableFrom: true, unavailableTo: true, unavailableReason: true } })
    : [];
  const awayNotes = awayRows.flatMap((row) => {
    const a = availability(row);
    return a.period ? [`${row.name}${a.away ? " is away now" : " will be away"} (${a.period}).`] : [];
  });
  const href = (s: Screen) => `/jobs/${id}/pre-audit?s=${s}`;
  const v = head?.number ?? 1;
  const statusText = record ? PRE_AUDIT_STATE_LABELS[record.state] : "Not started";
  const managers = [job.client.managerId, ...people.jointManagerIds].filter((x): x is string => !!x);

  return (
      <div className="flex max-w-5xl flex-col gap-5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-semibold text-navy">
            {job.client.name} · {fy}
          </h1>
          <StatusPill tone={record?.state === "APPROVED" ? "cobalt" : "gold"}>{statusText}</StatusPill>
          {head && <span className="text-sm text-navy/80">Version {head.number}</span>}
        </div>

        {!record && (
          <Card>
            <p className="text-sm text-navy">This job has not reached the Pre-audit stage, or it was approved before the Pre-Audit form existed. There is no Pre-Audit to show.</p>
          </Card>
        )}

        {record && head && (
          <>
            <nav aria-label="Pre-Audit sections" className="flex flex-wrap gap-2">
              {SCREENS.map((row) => (
                <Link key={row.id} href={href(row.id)} className={`rounded-md border px-4 py-2 text-sm font-medium ${row.id === screen ? "border-navy bg-navy text-white" : "border-line bg-white text-navy hover:bg-alabaster"}`}>
                  {row.label}
                </Link>
              ))}
            </nav>

            <Card>
              <p className="text-sm text-navy" role="status">
                <span className="font-semibold">Where it is now: </span>
                {statusText}
                {head.state === "SUBMITTED" && head.submittedAt && <> since {formatDateTime(head.submittedAt)} (submitted by {name(head.submittedById)}). Next: the Manager.</>}
                {head.state === "SENT_TO_PARTNER" && head.sentAt && <> since {formatDateTime(head.sentAt)}. Next: {record.delegatedToId && record.delegatedVersion === head.number ? `${name(record.delegatedToId)} (named by the Partner)` : "the signing Partner"}.</>}
                {head.state === "DRAFT" && <> Next: {people.picId ? name(people.picId) : people.submitterIds.map(name).join(", ") || "the Manager"} to submit.</>}
                {head.state === "APPROVED" && head.decidedAt && <> on {formatDateTime(head.decidedAt)} by {name(head.decidedById)}.</>}
              </p>
            </Card>
            <PreAuditSummary viewer={viewer} client={{ ...withJoint(job.client), assignedStaffIds: [people.picId, ...people.assistantIds].filter((x): x is string => !!x), fyeDay: job.client.fyeDay, fyeMonth: job.client.fyeMonth }} entityType={job.client.entityType} periodEnd={periodEnd} deadline={job.preAuditDeadline} content={content} />
            {awayNotes.length > 0 && (
              <Card>
                <p className="text-sm text-navy" role="status">
                  <span className="font-semibold">Away: </span>
                  {awayNotes.join(" ")} Waiting on this person may delay the Pre-Audit. Nothing is reassigned for you.
                </p>
              </Card>
            )}
            {head.state === "DRAFT" && head.number > 1 && (
              <Card>
                <p className="text-sm text-navy">
                  <span className="font-semibold">Returned to you.</span> {record.versions.find((row) => row.number === head.number - 1)?.returnReason}
                </p>
              </Card>
            )}
            {!editing && head.state === "DRAFT" && <p className="text-sm text-navy/80">You can read this Pre-Audit. Only the people on this job fill it in.</p>}

            {screen === "client" && (
              <Card title="1. Client and job">
                <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Fact label="Company" value={job.client.name} />
                  <Fact label="Financial period" value={`${fy}${periodEnd ? ` · year ended ${ymd(periodEnd)}` : ""}`} />
                  <Fact label="Status" value={`${job.client.dormant ? "Dormant" : "Active"} company`} />
                  <Fact label="Person in charge on this job" value={name(people.picId)} />
                  <Fact label="Assisting staff on this job" value={people.assistantIds.map(name).join(", ") || "None"} />
                  <Fact label="Manager" value={managers.map(name).join(", ")} />
                  <Fact label="Partner and signing partners" value={[job.client.partnerId, ...people.signingPartnerIds].filter((x): x is string => !!x).map(name).join(", ")} />
                  <Fact label="Pre-audit deadline" value={job.preAuditDeadline ? formatDate(job.preAuditDeadline) : null} />
                  <Fact label="Counts this job needs" value={[job.needsStockCount && "Stock", job.needsCashCount && "Cash", job.needsPpeSighting && "PPE sighting"].filter(Boolean).join(", ") || "None set"} />
                </dl>
                <p className="text-sm text-navy/80">
                  This is read from the job and the company record, so it is never typed again. {people.juniorOnly && "There is no Senior on this job: a Manager helps with the audit work section."}
                </p>
              </Card>
            )}

            {screen === "documents" && (
              <>
              <Card title="2. Documents">
                <p className="text-sm text-navy/80">
                  The office recorded {job.documents.length} document{job.documents.length === 1 ? "" : "s"} as received on the job page{job.documents.length > 0 ? `: ${job.documents.map((row) => row.name).join(", ")}` : ""}. Say below, for each category, what you have actually checked. Nothing is
                  marked Received for you.
                </p>
                <SectionForm action={savePreAuditSectionAction.bind(null, id, "documents")} version={v} stamp={content.stamps["documents"] ?? ""} editable={mayEdit}>
                  <div className="flex flex-col gap-4">
                    {DOC_CATEGORIES.map(({ key, label }) => (
                      <fieldset key={key} className="grid grid-cols-1 gap-3 rounded-md border border-line p-3 md:grid-cols-4">
                        <legend className="px-1 text-sm font-semibold text-navy">{label}</legend>
                        <Pick name={`v.${key}.status`} label="Status" value={content.documents[key].status} options={DOC_STATUSES.map((s) => [s, DOC_STATUS_LABELS[s]] as const)} readOnly={!mayEdit} />
                        <Line name={`v.${key}.note`} label="What is outstanding, or why not applicable" value={content.documents[key].note} readOnly={!mayEdit} />
                        <Line name={`v.${key}.followUp`} label="Follow-up: who and when" value={content.documents[key].followUp} readOnly={!mayEdit} />
                        <Line name={`v.${key}.evidenceRef`} label="Evidence or ABOT reference" value={content.documents[key].evidenceRef} readOnly={!mayEdit} />
                      </fieldset>
                    ))}
                  </div>
                </SectionForm>
              </Card>
              <Card title="Manager's marked checklist">
                <SectionForm action={savePreAuditSectionAction.bind(null, id, "checklist")} version={v} stamp={content.stamps["checklist"] ?? ""} editable={mayEdit}>
                  <ChecklistFields content={content} readOnly={!mayEdit} />
                </SectionForm>
              </Card>
              </>
            )}

            {screen === "findings" && (
              <>
                {!!job.periodId && periodEnd && (
                  <PreAuditFinancials viewer={viewer} client={{ ...withJoint(job.client), assignedStaffIds: [people.picId, ...people.assistantIds].filter((x): x is string => !!x), fyeDay: job.client.fyeDay, fyeMonth: job.client.fyeMonth }} year={job.year} periodEnd={auditPeriodEnd(job, job.client).endsOn} />
                )}
                <Card title="3. Sales, movements and preliminary findings">
                  <p className="text-sm text-navy/80">{salesRecorded ? "Annual sales for this period are on the company record above." : "Annual sales for this period are not on the company record yet: enter them above, or explain below why they are not available."}</p>
                  <SectionForm action={savePreAuditSectionAction.bind(null, id, "sales")} version={v} stamp={content.stamps["sales"] ?? ""} editable={mayEdit}>
                    <Area name="v.explanation" label="If sales are not available, why" value={content.sales.explanation} readOnly={!mayEdit} />
                    <Area name="v.previousYear" label="Relevant previous-year information" value={content.sales.previousYear} readOnly={!mayEdit} />
                    <Area name="v.movements" label="Significant financial movements and explanation" value={content.sales.movements} readOnly={!mayEdit} />
                    <Line name="v.source" label="Where the figures came from" value={content.sales.source} readOnly={!mayEdit} />
                    <Line name="v.sourceDate" label="Date of the figures" type="date" value={content.sales.sourceDate} readOnly={!mayEdit} />
                  </SectionForm>
                  <SectionForm action={savePreAuditSectionAction.bind(null, id, "findings")} version={v} stamp={content.stamps["findings"] ?? ""} editable={mayEdit}>
                    <Pick name="v.opening" label="Opening balances" value={content.findings.opening} options={OPENING_STATES.map((s) => [s, OPENING_LABELS[s]] as const)} readOnly={!mayEdit} />
                    <Area name="v.openingNote" label="Opening balance matters" value={content.findings.openingNote} readOnly={!mayEdit} />
                    <Area name="v.priorIssues" label="Prior-year issues still open or important" value={content.findings.priorIssues} readOnly={!mayEdit} />
                    <Area name="v.observations" label="Preliminary findings and risks" value={content.findings.observations} readOnly={!mayEdit} />
                    {job.needsStockCount && <Area name="v.stockCount" label="Stock count arrangement" value={content.findings.stockCount} rows={2} readOnly={!mayEdit} />}
                    {job.needsCashCount && <Area name="v.cashCount" label="Cash count arrangement" value={content.findings.cashCount} rows={2} readOnly={!mayEdit} />}
                    {job.needsPpeSighting && <Area name="v.ppeSighting" label="PPE sighting arrangement" value={content.findings.ppeSighting} rows={2} readOnly={!mayEdit} />}
                  </SectionForm>
                </Card>
              </>
            )}

            {screen === "work" && (
              <Card title="4. Proposed audit work">
                {content.work.enteredByManagerId && <p className="text-sm font-semibold text-navy">Entered by Manager ({name(content.work.enteredByManagerId)}): no Senior on this job.</p>}
                <SectionForm action={savePreAuditSectionAction.bind(null, id, "work")} version={v} stamp={content.stamps["work"] ?? ""} editable={mayEdit || mayHelp}>
                  <Area name="v.procedures" label="Proposed procedures and scope" rows={5} value={content.work.procedures} readOnly={!mayEdit && !mayHelp} />
                  <Area name="v.questions" label="Technical planning questions" value={content.work.questions} readOnly={!mayEdit && !mayHelp} />
                  <Line name="v.evidenceRef" label="ABOT or evidence reference" value={content.work.evidenceRef} readOnly={!mayEdit && !mayHelp} />
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                    <Line name="v.proposedCompletion" label="Proposed completion (proposed only)" type="date" value={content.work.proposedCompletion} readOnly={!mayEdit && !mayHelp} />
                    <Line name="v.proposedManagerReview" label="Proposed Manager review" type="date" value={content.work.proposedManagerReview} readOnly={!mayEdit && !mayHelp} />
                    <Line name="v.proposedPartnerReview" label="Proposed Partner review" type="date" value={content.work.proposedPartnerReview} readOnly={!mayEdit && !mayHelp} />
                  </div>
                  <Area name="v.staffFit" label="Proposed staff fit (a suggestion: it changes no assignment)" rows={2} value={content.work.staffFit} readOnly={!mayEdit && !mayHelp} />
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <Line name="v.estimatedHours" label="Estimated hours (optional note only)" value={content.work.estimatedHours} readOnly={!mayEdit && !mayHelp} />
                    <Line name="v.budgetRef" label="Approved budget reference (optional)" value={content.work.budgetRef} readOnly={!mayEdit && !mayHelp} />
                  </div>
                </SectionForm>
                <p className="text-sm text-navy/80">These dates and hours are proposals. They change no deadline, budget, timesheet or billing.</p>
              </Card>
            )}

            {screen === "review" && !!job.periodId && periodEnd && (reviewing || deciding || isReviewingManager(me, people) || me.role === "PARTNER") && (
              <PreAuditFinancials viewer={viewer} client={{ ...withJoint(job.client), assignedStaffIds: [people.picId, ...people.assistantIds].filter((x): x is string => !!x), fyeDay: job.client.fyeDay, fyeMonth: job.client.fyeMonth }} year={job.year} periodEnd={auditPeriodEnd(job, job.client).endsOn} />
            )}

            {screen === "review" && (
              <Card title="5. Readiness and submit">
                <SectionForm action={savePreAuditSectionAction.bind(null, id, "submit")} version={v} stamp={content.stamps["submit"] ?? ""} editable={mayEdit}>
                  <Pick name="v.readiness" label="Readiness recommendation" value={content.submit.readiness} options={READINESS.map((s) => [s, READINESS_LABELS[s]] as const)} readOnly={!mayEdit} />
                  <Area name="v.reviewerMatters" label="Matters for the reviewer's attention" value={content.submit.reviewerMatters} readOnly={!mayEdit} />
                  <Area name="v.blockers" label="Anything unresolved that blocks the start" value={content.submit.blockers} rows={2} readOnly={!mayEdit} />
                </SectionForm>
                {head.state === "DRAFT" && (
                  <div className="flex flex-col gap-3 rounded-md bg-readonly p-4">
                    <h3 className="text-sm font-semibold text-navy">Check before submitting</h3>
                    {problems.length === 0 ? (
                      <p className="text-sm text-navy">Everything the Manager needs is filled in. Not every document has to be received.</p>
                    ) : (
                      <ul className="list-disc pl-5 text-sm text-navy">
                        {problems.map((row) => (
                          <li key={row.message}>{row.message}</li>
                        ))}
                      </ul>
                    )}
                    {maySubmit ? (
                      <DecisionForm action={submitPreAuditAction.bind(null, id)} version={v} button="Submit for Manager review" />
                    ) : (
                      <p className="text-sm text-navy/80">Only the person in charge of this job submits.</p>
                    )}
                  </div>
                )}
              </Card>
            )}

            {(reviewing || head.state === "SENT_TO_PARTNER" || head.state === "APPROVED") && screen === "review" && (
              <Card title="Manager review">
                <ReviewPanel id={id} v={v} review={review} content={content} editable={reviewing} />
                {reviewing && (
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <DecisionForm action={returnToPicAction.bind(null, id)} version={v} button="Return to the person in charge" reasonLabel="Why is it being returned?" tone="secondary" />
                    <DecisionForm action={sendToPartnerAction.bind(null, id)} version={v} button="Send to the Partner">
                      <p className="text-sm text-navy/80">The reviewed version is locked when you send it. Finish and save your review first.</p>
                      {reviewProblems(review).length > 0 && (
                        <ul className="list-disc pl-5 text-sm text-navy">
                          {reviewProblems(review).map((line) => (
                            <li key={line}>{line}</li>
                          ))}
                        </ul>
                      )}
                    </DecisionForm>
                  </div>
                )}
              </Card>
            )}

            {deciding && screen === "review" && (
              <Card title="Partner decision">
                {blockers.length > 0 ? (
                  <div className="text-sm text-navy">
                    <p className="font-semibold">Cannot be approved yet:</p>
                    <ul className="list-disc pl-5">
                      {blockers.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="text-sm text-navy">No commencement blocker is recorded. Approval is still your decision: it is never automatic.</p>
                )}
                {record.delegatedToId && record.delegatedVersion === head.number && (
                  <p className="text-sm text-navy">Approval of this version has been handed to {name(record.delegatedToId)}. That is not an approval: they still have to approve it.</p>
                )}
                {canDecide && (
                  <DecisionForm action={approveAction.bind(null, id)} version={v} button="Approve and move the job to Ready" checkbox="I confirm the mandatory checklist and commencement blockers for this engagement." note />
                )}
                {partner && (
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <DecisionForm action={returnToManagerAction.bind(null, id)} version={v} button="Return to the Manager" reasonLabel="Why is it being returned?" tone="secondary" />
                    <DecisionForm action={delegateAction.bind(null, id)} version={v} button="Hand approval to this Manager" tone="secondary">
                      <label className={labelClass}>
                        Named Manager
                        <select name="managerId" className={inputClass} defaultValue="">
                          <option value="" disabled>
                            Choose a Manager
                          </option>
                          {managers.map((managerId) => (
                            <option key={managerId} value={managerId}>
                              {name(managerId)}
                            </option>
                          ))}
                        </select>
                      </label>
                    </DecisionForm>
                  </div>
                )}
                {delegate && <p className="text-sm text-navy">The Partner named you to approve this version.</p>}
              </Card>
            )}

            <Card title="History">
              <ul className="flex flex-col gap-2 text-sm text-navy">
                {[...record.versions].reverse().map((row) => (
                  <li key={row.id}>
                    <span className="font-semibold">Version {row.number}</span> · {PRE_AUDIT_VERSION_LABELS[row.state]}
                    {row.submittedAt && <> · submitted {formatDateTime(row.submittedAt)} by {name(row.submittedById)}</>}
                    {row.sentAt && <> · sent {formatDateTime(row.sentAt)}</>}
                    {row.decidedAt && <> · decided {formatDateTime(row.decidedAt)} by {name(row.decidedById)}</>}
                    {row.returnReason && <> · reason: {row.returnReason}</>}
                    {row.decisionNote && <> · note: {row.decisionNote}</>}
                  </li>
                ))}
              </ul>
            </Card>
          </>
        )}
      </div>
  );
}

export default function PreAuditPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <PageShell title="Pre-Audit" parent={{ label: "Job", href: "/jobs" }}>
      <Suspense fallback={null}>
        <PreAuditDetails params={params} searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}

function ReviewPanel({ id, v, review, content, editable }: { id: string; v: number; review: PreAuditReview; content: PreAuditContent; editable: boolean }) {
  const yes = [["", "Not decided yet"], ["RESOLVED", "Resolved"], ["UNRESOLVED", "Unresolved"]] as const;
  return (
    <SectionForm action={saveReviewAction.bind(null, id)} version={v} stamp={review.stamp} saveLabel="Save review" editable={editable}>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Pick name="r.acceptance" label="Engagement acceptance" value={review.acceptance} options={yes} readOnly={!editable} />
        <Pick name="r.independence" label="Independence" value={review.independence} options={yes} readOnly={!editable} />
        <Pick name="r.technical" label="Technical review" value={review.technical} options={TECHNICAL.map((s) => [s, TECHNICAL_LABELS[s]] as const)} readOnly={!editable} />
        <Pick name="r.readiness" label="Readiness" value={review.readiness} options={READINESS.map((s) => [s, READINESS_LABELS[s]] as const)} readOnly={!editable} />
      </div>
      {/* Folded at the Partner's request (26/12/2026). Still recorded and still required; opens itself while the Manager has one to fill. */}
      <details open={editable && !(review.evidenceRef && review.materiality && review.riskResponse)} className="rounded-md border border-line px-3 py-2">
        <summary className="cursor-pointer text-sm font-medium text-navy">Audit file details: evidence reference, materiality, risk response, reviewer note</summary>
        <div className="mt-2 flex flex-col gap-3">
          <Line name="r.evidenceRef" label="Acceptance and independence evidence reference" value={review.evidenceRef} readOnly={!editable} />
          <Line name="r.materiality" label="Materiality" value={review.materiality} readOnly={!editable} />
          <Area name="r.riskResponse" label="Risk response and approach" value={review.riskResponse} readOnly={!editable} />
          <Area name="r.note" label="Reviewer note" value={review.note} rows={2} readOnly={!editable} />
        </div>
      </details>
      <fieldset className="flex flex-col gap-1">
        <legend className="text-sm font-medium text-navy">Documents that must be in hand before work starts</legend>
        {DOC_CATEGORIES.map(({ key, label }) => (
          <label key={key} className="flex items-center gap-2 text-sm text-navy">
            <input type="checkbox" name="r.blockingDocs" value={key} defaultChecked={review.blockingDocs.includes(key)} disabled={!editable} className="h-4 w-4" />
            {label} <span className="text-navy/70">({DOC_STATUS_LABELS[content.documents[key].status]})</span>
          </label>
        ))}
      </fieldset>
    </SectionForm>
  );
}
