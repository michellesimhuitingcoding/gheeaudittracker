import type { Metadata } from "next";
import { JOINT_NAMED, isManagerOf, managerLabel, withJoint } from "@/lib/clients/manager-of";
import Link from "next/link";
import { recordMitrsAction } from "../../jobs/actions";
import { MITRS_STAGES, canRecordMitrs } from "@/lib/jobs/completion";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageShell } from "@/components/page-shell";
import { Card, DataTable, StatusPill, primaryButtonClass } from "@/components/ui";
import { applyServiceTeamToPage } from "@/lib/teams/service-team";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/deadlines";
import { formatDateTime, todayInMyt } from "@/lib/format";
import {
  TAX_FORM_LABELS,
  checkTaxMove,
  needsTaxReviewNote,
  isTaxStageRescue,
  ordinalMonth,
  skipsPartnerReview,
  stagesFor,
} from "@/lib/tax/forms";
import { hasClosingSteps, isNilFormE, isTaxJobFinished, taxStageName, needsMitrs, mitrsDueDate, MITRS_DAYS, recordsTaxPaid, SUBMITTED_STAGES, TAX_FORM_NAMES } from "@/lib/tax/forms";
import { teamOf } from "@/lib/tax/service";
import { RECON_LABELS, needsPrepReconciliation, readSourceFacts, reconciliationState } from "@/lib/tax/reconcile";
import { OPERATIONAL_ROLES, isManagerRole } from "@/lib/roles";
import { ConfirmBasisForm, ReconcileForm } from "../early-form";
import { confirmBasisPeriodAction, reconcileFormCAction } from "../actions";
import { effectiveBasis } from "@/lib/tax/service";
import { YA_LABEL } from "@/lib/tax/basis";
import { NoPermission } from "@/components/no-permission";
import { canViewClient } from "@/lib/clients/permissions";
import { isSecretarialRole } from "@/lib/roles";
import { AdminStepButton, DespatchForm, NoDespatchForm, MitrsForm, StageMoveForm, SubmittedDateForm, TaxPaidForm } from "../../jobs/job-forms";
import { daysSince } from "@/lib/checkin/activity";
import { DespatchFlag } from "@/components/despatch-flag";
import { despatchPending } from "@/lib/jobs/despatch-flag";
import { CLOSING_STEPS, CLOSING_STEP_LABELS, canDoClosingStep, closingStepsFor, isClosingRescue } from "@/lib/jobs/stages";
import { canRecordDespatch } from "@/lib/jobs/despatch";
import type { TaxStage } from "@/generated/prisma/enums";
import { TeamCard, TimesheetCard } from "../../jobs/job-cards";
import { clientPeopleOptions } from "@/lib/clients/queries";
import { canCreateAuditJob } from "@/lib/jobs/service";
import { recentWorkText } from "@/lib/checkin/recent";
import { picLine } from "@/lib/clients/pic-line";
import { canAddAssistingStaff } from "@/lib/jobs/team";
import { NotesSection } from "../../notes/notes-section";
import { assignTaxJobTeamAction } from "../../jobs/actions";
import { timesheetCategories } from "@/lib/timesheet/permissions";
import {
  addTaxDocumentAction,
  removeTaxDocumentAction,
  setFormEFieldsAction,
  answerRevisionAction,
  moveTaxStageAction,
  completeTaxAdminStepAction,
  recordTaxDespatchAction,
  recordTaxNoDespatchAction,
  resetTaxDueDateAction,
  setTaxDueDateAction,
  setTaxExtrasAction,
  setSubmittedDateAction,
  setTaxPaidDateAction,
} from "../actions";
import { DueDateForm, NoChangeForm, RevisedForm, TaxExtrasForm } from "../tax-forms";
import { canRecordDocuments } from "@/lib/jobs/documents";
import { SUBMITTED_STAGES, canChangeDueDate, canSetSubmittedDate } from "@/lib/tax/permissions";
import { FormEFieldsForm } from "../tax-forms";
import { AddDocumentForm, RemoveDocumentButton } from "../../jobs/document-forms";
import { canAnswerRevision } from "@/lib/tax/permissions";

const TAX_DOCUMENTS = ["Accounts", "Tax computation schedules", "EA forms", "Payroll summary", "Fixed asset schedule", "CP204 estimate", "Dividend vouchers"];

import { ScrollToHash } from "@/components/scroll-to-hash";

export const metadata: Metadata = { title: "Tax job" };

const EA_OPTIONS = [
  { value: "NOT_YET", label: "Not yet received" },
  { value: "RECEIVED", label: "Received from client" },
  { value: "PREPARED_BY_US", label: "Prepared by us" },
];

async function TaxJobDetails({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireStaff();
  const { id } = await params;
  const job = await db.taxJob.findUnique({
    where: { id },
    include: {
      client: {
        include: {
          signingPartners: true,
          jointManagers: JOINT_NAMED,
          assignedStaff: { include: { staff: { select: { name: true } } } },
          manager: { select: { name: true } },
          senior: { select: { name: true } },
        },
      },
      despatchedBy: { select: { name: true } },
      submittedBy: { select: { name: true } },
      documents: { where: { removedAt: null }, orderBy: [{ receivedOn: "asc" }, { createdAt: "asc" }], include: { receivedBy: { select: { name: true } } } },
      timesheetReviewedBy: { select: { name: true } },
      timesheetBilledBy: { select: { name: true } },
      mitrsUploadedBy: { select: { name: true } },
      revisionReminders: { orderBy: { month: "asc" }, include: { answeredBy: { select: { name: true } } } },
      stageChanges: { orderBy: { at: "desc" }, include: { by: { select: { name: true } } } },
    },
  });
  if (!job) notFound();
  await applyServiceTeamToPage(job, "TAX");
  if (isSecretarialRole(viewer.role)) return <NoPermission />;

  // A bill the Manager sent to Admin for this job and Admin has not recorded yet.
  const billWaiting = (await db.timeBilling.count({ where: { taxJobId: job.id, billedAt: null } })) > 0;

  const team = teamOf(job.client);
  const standingStaffIds = job.client.assignedStaff.filter((row) => !row.retainedForPeriodId).map((row) => row.staffId);
  // Everyone can read a tax job. Only the client's team moves it or adds notes.
  const canWork = canViewClient(viewer, { ...withJoint(job.client), assignedStaffIds: team.assignedStaffIds });
  const skip = skipsPartnerReview(job.form, job.client.entityType);
  const closing = hasClosingSteps(job.form, job.client.entityType);
  const formC = job.form === "FORM_C";
  const move = checkTaxMove(viewer, job.stage, team, skip, closing, formC, needsMitrs(job.form));
  const stages = stagesFor(skip, closing, formC);
  const label = (stage: TaxStage) => taxStageName(stage, job.form, job.client.entityType);
  // Form C and Form PT are finished by the MITRS submission, entered where the next move would be.
  const mitrsDue = needsMitrs(job.form) && MITRS_STAGES.includes(job.stage) && !job.mitrsUploadedAt;
  const entries = await db.timesheetEntry.findMany({
    where: { taxJobId: job.id },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    include: { staff: { select: { id: true, name: true, role: true } } },
  });
  const asManager = canCreateAuditJob(viewer, job.client);
  const people = asManager || canAddAssistingStaff(viewer, job.client)
    ? await clientPeopleOptions({ ...job.client, signingPartnerIds: team.signingPartnerIds, assignedStaffIds: standingStaffIds })
    : null;
  const teamChoice = people
    ? { seniors: people.seniors, assignable: people.assignable, seniorId: job.client.seniorId, assignedStaffIds: standingStaffIds, assistOnly: !asManager }
    : null;
  const finished = isTaxJobFinished(job);
  const currentIndex = stages.indexOf(job.stage);
  const today = todayInMyt();
  const due = job.dueDate ? job.dueDate.toISOString().slice(0, 10) : null;
  const edited = Boolean(job.dueDateEditedAt);
  const formName = job.title ? `${TAX_FORM_LABELS[job.form]}: ${job.title}` : TAX_FORM_LABELS[job.form];


  const basis = ["FORM_C", "CP204", "CP204A", "CP204B"].includes(job.form) ? await db.$transaction((tx) => effectiveBasis(tx, job)) : null;
  const mayConfirmBasis = viewer.role === "MASTER_ADMIN" || (viewer.role === "PARTNER" && (job.client.partnerId === viewer.id || job.client.signingPartners.some((row) => row.partnerId === viewer.id))) || (isManagerRole(viewer.role) && isManagerOf(viewer.id, withJoint(job.client)));
  const recon = await (async () => {
    const facts = job.earlyDraftAt ? await db.$transaction((tx) => readSourceFacts(tx, job)) : { auditId: null, final: false, backwardMoves: 0, periodStart: "", periodEnd: "", salesRevisionId: null };
    const state = reconciliationState(job, facts);
    const onTeam = job.client.seniorId === viewer.id || job.client.assignedStaff.some((row) => row.staffId === viewer.id);
    const mayReconcile = isManagerRole(viewer.role) ? isManagerOf(viewer.id, withJoint(job.client)) : OPERATIONAL_ROLES.includes(viewer.role) && onTeam;
    return { facts, state, mayReconcile };
  })();

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-4 rounded-lg border border-t-4 border-line border-t-cobalt bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <Link href={`/clients/${job.client.id}`} className="text-lg font-semibold text-navy hover:text-cobalt hover:underline">
              {job.client.name}
            </Link>
            <span className="text-sm text-navy/80">
              {formName} · year end {formatDate(job.periodEnd)}
            </span>
            <span className="text-sm text-navy/80">
              {TAX_FORM_NAMES[job.form]}
              {job.noticeDate && ` · notice dated ${formatDate(job.noticeDate)}`}
              {job.form === "FORM_E" &&
                isNilFormE(job.client) &&
                (job.client.hasEmployees === "NO"
                  ? " · nil return (no employees, but the company has an E number)"
                  : " · please confirm whether the company has staff")}
            </span>
            <span className="text-sm text-navy/80">
              Manager {managerLabel(job.client.manager?.name, job.client.jointManagers) ?? "—"} · PIC {picLine(job.client.senior?.name, job.client.assignedStaff.map((row) => row.staff.name))}
            </span>
            <span className="text-sm text-navy/80">{recentWorkText(entries.map((entry) => ({ name: entry.staff.name, date: entry.date })))}</span>
          </div>
          <StatusPill tone={finished ? "cobalt" : job.stage === "DOCS_IN" ? "muted" : "gold"}>
            {label(job.stage)}
          </StatusPill>
          {despatchPending({ kind: "tax", stage: job.stage, despatchedAt: job.despatchedAt, noDespatch: job.noDespatch, finishedAt: job.stageChanges[0]?.at ?? job.createdAt }) && (
            <a href="#despatch"><DespatchFlag days={daysSince(job.stageChanges[0]?.at ?? job.createdAt)} /></a>
          )}
        </div>
        <ol className="flex flex-wrap gap-2 text-xs">
          {stages.map((stage, index) => (
            <li
              key={stage}
              aria-current={index === currentIndex ? "step" : undefined}
              className={`rounded-full border px-2.5 py-0.5 font-semibold ${
                index < currentIndex
                  ? "border-cobalt/30 bg-cobalt/10 text-cobalt"
                  : index === currentIndex
                    ? "border-cobalt bg-cobalt text-white"
                    : "border-line bg-alabaster text-navy/80"
              }`}
            >
              {label(stage)}
            </li>
          ))}
        </ol>
        {SUBMITTED_STAGES.includes(job.stage) && (
          <div className="flex flex-col gap-1">
            <p className="text-sm text-navy">
              {job.submittedOn ? (
                <>
                  Submitted on <strong>{formatDate(job.submittedOn)}</strong>
                  {job.submittedBy && <span className="text-navy/80"> · recorded by {job.submittedBy.name}</span>}
                </>
              ) : (
                "Submission date not recorded."
              )}
              {job.mitrsUploadedAt && (
                <span className="block">
                  MITRS on <strong>{formatDate(job.mitrsUploadedAt)}</strong>
                </span>
              )}
            </p>
            {canSetSubmittedDate(viewer, job.client) && (
              <SubmittedDateForm action={setSubmittedDateAction.bind(null, job.id)} current={job.submittedOn ? job.submittedOn.toISOString().slice(0, 10) : ""} today={today} />
            )}
          </div>
        )}
        {/* Tax is paid with the return, so the date is asked for only once it has been submitted. */}
        {recordsTaxPaid(job.form) && (job.submittedOn || job.taxPaidOn || SUBMITTED_STAGES.includes(job.stage)) &&
          (canRecordDocuments(viewer, job.client) ? (
            <TaxPaidForm action={setTaxPaidDateAction.bind(null, job.id)} current={job.taxPaidOn ? job.taxPaidOn.toISOString().slice(0, 10) : ""} today={today} />
          ) : (
            <p className="text-sm text-navy">{job.taxPaidOn ? `Tax paid on ${formatDate(job.taxPaidOn)}` : "Tax payment not recorded."}</p>
          ))}
        {canChangeDueDate(viewer.role) && (
        <details id="due-date" className="scroll-mt-20 text-sm text-navy">
          <summary className="cursor-pointer underline">Change reminder date</summary>
          <div className="pt-2">
            <DueDateForm
              action={setTaxDueDateAction.bind(null, job.id)}
              reset={resetTaxDueDateAction.bind(null, job.id)}
              current={due ?? ""}
              canReset={edited && Boolean(job.calculatedDueDate)}
            />
          </div>
        </details>
        )}
        {canWork && timesheetCategories(viewer.role).length > 0 && job.timesheetLock === "OPEN" && (
          <div>
            <Link href={`/timesheet?job=tax:${job.id}#log-entry`} className={primaryButtonClass}>
              Log time
            </Link>
          </div>
        )}
        {skip && <p className="text-xs text-navy/80">This job has no Partner Review: Manager Review goes straight to {label("CLIENT_OK")}.</p>}
      </section>

      {(job.stage === "DESPATCH" || job.stage === "DONE") && (
        <div id={job.stage === "DESPATCH" ? "action" : "despatch"} className="scroll-mt-20">
        <Card title={job.stage === "DESPATCH" ? "Client sign and despatch" : "Despatch"}>
          {job.despatchedAt ? (
            <p className="text-sm text-navy">
              {job.despatchMethod === "CLIENT_COLLECTED" ? "Collected by the client" : "Despatched by the company"} on {formatDate(job.despatchedAt)}
              {job.despatchedBy && <span className="text-navy/80"> · recorded by {job.despatchedBy.name}</span>}. This tax job is complete.
            </p>
          ) : job.noDespatch ? (
            <p className="text-sm text-navy">
              Nothing to despatch: {job.noDespatchNote ?? "nothing is handed over"}.
              {job.stage === "DESPATCH" && " This tax job is complete."}
            </p>
          ) : (
            <>
              <p className="text-sm text-navy">
                Waiting for the team to confirm everything was sent back to the client (despatch)
                {" "}
                ({daysSince(job.stageChanges[0]?.at ?? job.createdAt)} {daysSince(job.stageChanges[0]?.at ?? job.createdAt) === 1 ? "day" : "days"} so far). Record whether the company despatched it or the client collected it, with the date, or say nothing is handed over. Nobody is chased, but the job shows &ldquo;Despatch not done&rdquo; until you do.
              </p>
              {canWork && canRecordDespatch(viewer.role) && (
                <div className="flex flex-col gap-4">
                  <DespatchForm action={recordTaxDespatchAction.bind(null, job.id)} today={todayInMyt()} />
                  <NoDespatchForm action={recordTaxNoDespatchAction.bind(null, job.id)} />
                </div>
              )}
            </>
          )}
        </Card>
        </div>
      )}

      {job.stage === "PRINTING" ? (
        <div id="action" className="scroll-mt-20">
        <Card title="Printing and billing">
          <p className="mb-3 text-sm text-navy/80">
            Audit Admin prints the report and Admin raises the bill, in either order. The job moves to despatch when both are done.
          </p>
          <ul className="flex flex-col gap-4">
            {CLOSING_STEPS.map((step) => {
              const text = CLOSING_STEP_LABELS[step];
              const on = step === "PRINTING" ? job.printedAt : job.billedAt;
              return (
                <li key={step} className="flex flex-col gap-2">
                  <span className="text-sm font-medium text-navy">
                    {text.title}:{" "}
                    {on ? <span className="font-normal">{text.done} on {formatDate(on)}</span> : <span className="font-normal text-navy/80">not done yet</span>}
                  </span>
                  {(closingStepsFor(viewer.role, job).includes(step) || canDoClosingStep(viewer.role, step)) && (
                    <AdminStepButton
                      action={completeTaxAdminStepAction.bind(null, job.id, step)}
                      label={text.button}
                      dateLabel={text.dateLabel}
                      today={todayInMyt()}
                      rescue={isClosingRescue(viewer.role, step)}
                      askInvoice={step === "BILL" && billWaiting}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
        </div>
      ) : (
        (job.printedAt || job.billedAt) && (
          <Card title="Printing and billing">
            <ul className="flex flex-col gap-1 text-sm text-navy">
              {job.printedAt && <li>Printed on {formatDate(job.printedAt)}</li>}
              {job.billedAt && <li>Billed on {formatDate(job.billedAt)}</li>}
            </ul>
          </Card>
        )
      )}

      {basis && (
        <Card title={`${YA_LABEL(basis)} · basis period`} className={basis.exceptional && !job.basisConfirmedAt ? "border-2 !border-gold" : ""}>
          <p className="text-sm text-navy" role="status">
            {basis.start ? `${formatDate(new Date(`${basis.start}T00:00:00Z`))} to ` : "Ends "}
            {formatDate(new Date(`${basis.end}T00:00:00Z`))}
            {basis.months !== null && ` (${basis.months} months${basis.kind === "normal" ? "" : `, ${basis.kind}`})`}.{" "}
            {basis.exceptional ? (job.basisConfirmedAt ? `Dates confirmed on ${formatDateTime(job.basisConfirmedAt)}.` : "Short, long or combined period: an authorised person needs to confirm the dates and YA.") : "Normal 12-month period."}
          </p>
          {(basis.exceptional || basis.reasons.length > 0) && (
            <details className="text-sm text-navy/80">
              <summary className="cursor-pointer font-semibold text-navy">Details</summary>
              <ul className="list-disc pl-5">
                {basis.reasons.map((line) => (
                  <li key={line}>{line}</li>
                ))}
                {basis.exceptional && <li>CP204 is worked out as 31 days before the first day of this basis period (LHDN&rsquo;s published examples). Revision months (6th, 9th, 11th) are counted from that start and any month beyond the period is left out.</li>}
                {basis.exceptional && <li>Check whether a CP204B (notification of a change in accounting period) is also needed for this company. The system does not decide this. A CP204B job is due 30 days before the relevant closing date (31 days before it, counted as for CP204): for a shortened period use the new closing date, for an extended period use the original closing date.</li>}
                {job.basisConfirmedNote && <li>Relied on: {job.basisConfirmedNote}</li>}
              </ul>
            </details>
          )}
          {basis.exceptional && !job.basisConfirmedAt && (mayConfirmBasis ? <ConfirmBasisForm action={confirmBasisPeriodAction.bind(null, job.id)} /> : <p className="text-sm text-navy/80">The client&rsquo;s Manager, the client&rsquo;s Partner or the Master Admin confirms this.</p>)}
        </Card>
      )}

      {job.earlyDraftAt && (
        <Card title="Reconciliation to the final audit" className="border-2 !border-gold">
          <p className="text-sm text-navy" role="status">
            <span className="font-semibold">Status: </span>
            {RECON_LABELS[recon.state]}. Started early on {formatDateTime(job.earlyDraftAt)}.
            {job.reconciledAt && recon.state === "VALID" && <> Reconciled on {formatDateTime(job.reconciledAt)}{job.reconciledNote ? `: ${job.reconciledNote}` : ""}.</>}
          </p>
          {!recon.facts.final && <p className="text-sm text-navy/80">The audit is not final yet. This draft uses provisional figures. It can be prepared and reviewed, but not approved at Manager or Partner review, nor submitted, until the audit is final and this is reconciled.</p>}
          {recon.facts.final && recon.state !== "VALID" && recon.mayReconcile && <ReconcileForm action={reconcileFormCAction.bind(null, job.id)} label={recon.state === "STALE" ? "Reconcile again" : "Reconcile to the final audit"} />}
          {recon.facts.final && recon.state !== "VALID" && !recon.mayReconcile && <p className="text-sm text-navy/80">The Manager, the person in charge or the assigned staff reconcile this.</p>}
        </Card>
      )}

      {job.stage !== "PRINTING" && (
      <div id={job.stage === "DESPATCH" ? "move-stage" : "action"} className="scroll-mt-20">
      <Card title={mitrsDue ? "MITRS submission" : "Move stage"} className="border-2 !border-cobalt">
        {job.mitrsUploadedAt && (
          <p className="text-sm text-navy">
            MITRS submitted on {formatDate(job.mitrsUploadedAt)}
            {job.mitrsUploadedBy && <span className="text-navy/80"> · {job.mitrsUploadedBy.name}</span>}.
          </p>
        )}
        {mitrsDue && due && (
          <p className="text-sm font-semibold text-gold-ink">
            Submit to MITRS by {formatDate(new Date(`${mitrsDueDate(due, edited)}T00:00:00Z`))} ({MITRS_DAYS} days after {edited ? "the changed due date" : "the e-filing grace cut-off"}).
          </p>
        )}
        {mitrsDue ? (
          canRecordMitrs(viewer, job.client) ? (
            <MitrsForm action={recordMitrsAction.bind(null, job.id)} today={today} />
          ) : (
            <p className="text-sm text-navy/80">Waiting for the person in charge to submit to MITRS.</p>
          )
        ) : job.mitrsUploadedAt ? null : !canWork ? (
          <p className="rounded-md border border-line bg-alabaster px-3 py-2 text-sm text-navy/80">
            Only the client’s team can move this job’s stage.
          </p>
        ) : move.ok ? (
          <StageMoveForm
            action={moveTaxStageAction.bind(null, job.id)}
            fromStage={job.stage}
            toLabel={label(move.to)}
            needsReviewNote={needsTaxReviewNote(job.stage)}
            allowNoPoints
            submission={move.to === "FILED" ? { today } : undefined}
            rescue={isTaxStageRescue(viewer.role, job.stage)}
            reconcile={needsPrepReconciliation(job.form, job.client.entityType, job.stage)}
          />
        ) : (
          <p className="rounded-md border border-line bg-alabaster px-3 py-2 text-sm text-navy/80">{move.reason}</p>
        )}
      </Card>
      </div>
      )}

      <div id="notes" className="scroll-mt-20">
        <NotesSection clientId={job.client.id} taxJobId={job.id} canAdd={canWork} />
      </div>

      <TeamCard
        action={assignTaxJobTeamAction.bind(null, job.id)}
        choice={teamChoice}
        senior={job.client.senior?.name ?? null}
        assigned={job.client.assignedStaff.map((row) => row.staff.name)}
      />

      <div id="documents" className="scroll-mt-20">
      <Card title="Documents received">
        {job.documents.length === 0 ? (
          <p className="text-sm text-navy/80">
            {job.docsReceivedAt ? `Marked received ${formatDate(job.docsReceivedAt)}. No documents listed.` : "No documents recorded."}
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {job.documents.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm text-navy">
                <span>
                  <span className="font-semibold">{row.name}</span>
                  <span className="text-navy/80"> · received {formatDate(row.receivedOn)} by {row.receivedBy.name}</span>
                </span>
                {canRecordDocuments(viewer, job.client) && (
                  <RemoveDocumentButton action={removeTaxDocumentAction.bind(null, row.id)} name={row.name} />
                )}
              </li>
            ))}
          </ul>
        )}
        {canRecordDocuments(viewer, job.client) && (
          <AddDocumentForm action={addTaxDocumentAction.bind(null, job.id)} today={today} accounts={false} suggestions={TAX_DOCUMENTS} />
        )}
      </Card>
      </div>

      <TimesheetCard
        viewer={viewer}
        client={job.client}
        entries={entries}
        lock={job.timesheetLock}
        target={{ taxJobId: job.id }}
        lockedTo={job.timeLockedTo}
      />

      {job.form === "CP204" && (
        <Card title="CP204 submissions">
          <DataTable>
            <thead>
              <tr>
                <th>CP204</th>
                <th>Submitted</th>
                <th>Recorded by</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="font-semibold">Original estimate</td>
                <td>{job.submittedOn ? formatDate(job.submittedOn) : "Not submitted yet"}</td>
                <td>{job.submittedBy?.name ?? "—"}</td>
              </tr>
              {job.revisionReminders.map((reminder) => {
                const notYet = reminder.opensOn.toISOString().slice(0, 10) > today;
                const undated = reminder.status === "REVISED" && !reminder.submittedOn;
                const action = answerRevisionAction.bind(null, reminder.id);
                return (
                  <tr key={reminder.id}>
                    <td className="font-semibold">{ordinalMonth(reminder.month)}</td>
                    <td>
                      {reminder.submittedOn ? (
                        `Revised, ${formatDate(reminder.submittedOn)}`
                      ) : reminder.status === "NO_CHANGE" ? (
                        "No change"
                      ) : notYet ? (
                        <span className="text-navy/80">Not open yet</span>
                      ) : canAnswerRevision(viewer.role) ? (
                        <div className="flex flex-wrap items-end gap-4">
                          {!undated && <NoChangeForm action={action} />}
                          <RevisedForm action={action} today={today} />
                        </div>
                      ) : undated ? (
                        "Revised, date not recorded"
                      ) : (
                        "Not recorded"
                      )}
                    </td>
                    <td>{reminder.answeredBy?.name ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </DataTable>
        </Card>
      )}

      {job.form === "FORM_BE" && (
        <Card title="Form EA and rental income">
          <TaxExtrasForm
            action={setTaxExtrasAction.bind(null, job.id)}
            defaults={{
              eaStatus: job.eaStatus ?? "NOT_YET",
              hasRentalIncome: job.hasRentalIncome,
              rentalStatementDone: job.rentalStatementDone,
            }}
            eaOptions={EA_OPTIONS}
            canEdit={canWork}
          />
        </Card>
      )}

      {job.form === "FORM_E" && (
        <Card title="Company staff">
          <FormEFieldsForm
            action={setFormEFieldsAction.bind(null, job.client.id)}
            defaults={{ hasEmployees: job.client.hasEmployees, employerENo: job.client.employerENo ?? "", formEService: job.client.formEService ?? "" }}
          />
        </Card>
      )}

      <ScrollToHash />

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-navy/80">History</h2>
        <DataTable>
          <thead>
            <tr>
              <th>When (MYT)</th>
              <th>Who</th>
              <th>Stage</th>
              <th>Hours</th>
              <th>Progress note</th>
              <th>Next action</th>
              <th>Review note</th>
            </tr>
          </thead>
          <tbody>
            {job.stageChanges.map((change) => (
              <tr key={change.id}>
                <td className="whitespace-nowrap">{formatDateTime(change.at)}</td>
                <td>{change.by.name}</td>
                <td>
                  {change.fromStage ? label(change.fromStage) : "—"} → {label(change.toStage)}
                </td>
                <td>{Number(change.hours) > 0 ? change.hours.toString() : "—"}</td>
                <td className="whitespace-pre-wrap">{change.progressNote}</td>
                <td>{change.nextAction}</td>
                <td className="whitespace-pre-wrap">{change.reviewNote ?? "—"}</td>
              </tr>
            ))}
            {job.stageChanges.length === 0 && (
              <tr>
                <td colSpan={7} className="text-navy/80">
                  No stage changes yet.
                </td>
              </tr>
            )}
          </tbody>
        </DataTable>
      </section>
    </div>
  );
}

export default function TaxJobPage({ params }: PageProps<"/tax-jobs/[id]">) {
  return (
    <PageShell title="Tax job" parent={{ label: "Tax jobs", href: "/tax-jobs" }}>
      <Suspense fallback={null}>
        <TaxJobDetails params={params} />
      </Suspense>
    </PageShell>
  );
}
