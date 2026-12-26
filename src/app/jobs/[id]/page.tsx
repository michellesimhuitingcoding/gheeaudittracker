import type { Metadata } from "next";
import { JOINT_NAMED, isManagerOf, managerLabel, withJoint } from "@/lib/clients/manager-of";
import { PreAuditFinancials } from "./pre-audit-financials";
import Link from "next/link";
import { EARLY_AUDIT_STAGES } from "@/lib/tax/reconcile";
import { OPERATIONAL_ROLES, isManagerRole } from "@/lib/roles";
import { StartEarlyFormC } from "../../tax-jobs/early-form";
import { startEarlyFormCAction } from "../../tax-jobs/actions";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageShell } from "@/components/page-shell";
import { Card, DataTable, StatusPill } from "@/components/ui";
import { NoPermission } from "@/components/no-permission";
import { canViewClient, secretarialSeesJob } from "@/lib/clients/permissions";
import { isSecretarialRole } from "@/lib/roles";
import { applyServiceTeamToPage } from "@/lib/teams/service-team";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { taxStageName } from "@/lib/tax/forms";
import { formatDate, isoDate } from "@/lib/deadlines";
import { formatDateTime, todayInMyt } from "@/lib/format";
import { canSetPreAuditDeadline } from "@/lib/jobs/deadline";
import { clientPeopleOptions } from "@/lib/clients/queries";
import { canCreateAuditJob } from "@/lib/jobs/service";
import { picLine } from "@/lib/clients/pic-line";
import { recentWorkText } from "@/lib/checkin/recent";
import { canAddAssistingStaff } from "@/lib/jobs/team";
import { TeamCard, TimesheetCard } from "../job-cards";
import { stageTone } from "@/lib/status-tones";
import { canRecordDespatch } from "@/lib/jobs/despatch";
import { canRecordSecretarialFor } from "@/lib/jobs/secretarial";
import { auditPeriodEnd } from "@/lib/periods/dates";
import { archiveBlockers, canArchive, canRecordXbrl } from "@/lib/jobs/completion";
import { PRE_AUDIT_STATE_LABELS } from "@/lib/preaudit/labels";
import { canRecordDocuments } from "@/lib/jobs/documents";
import { primaryButtonClass } from "@/components/ui";
import { canAnswerQuery, canCloseQuery, canRaiseQuery } from "@/lib/jobs/queries";
import {
  CLOSING_STEPS,
  CLOSING_STEP_LABELS,
  SECRETARIAL_STAGES,
  SECRETARIAL_STEPS,
  SECRETARIAL_STEP_LABELS,
  STAGES,
  STAGE_LABELS,
  checkStageMove,
  isStageRescue,
  closingStepDone,
  canDoClosingStep,
  isClosingRescue,
  closingStepsFor,
  needsReviewNote,
  secretarialStepDone,
  stageLabel,
} from "@/lib/jobs/stages";
import {
  addAuditDocumentAction,
  assignJobTeamAction,
  archiveAuditAction,
  recordXbrlAction,
  answerQueryAction,
  closeQueryAction,
  raiseQueryAction,
  removeAuditDocumentAction,
  completeAdminStepAction,
  completeSecretarialStepAction,
  recordDespatchAction,
  recordNoDespatchAction,
  confirmPreAuditDeadlineAction,
  moveAuditStageAction,
} from "../actions";
import { AddDocumentForm, RemoveDocumentButton } from "../document-forms";
import { CloseQueryButton, QueryTextForm } from "../query-forms";
import { ArchiveButton, DatedForm } from "../completion-forms";
import { NotesSection } from "../../notes/notes-section";
import { timesheetCategories } from "@/lib/timesheet/permissions";
import { CountsCard, ExtensionRequests, PreAuditUpdateRequests } from "./job-batch";
import { DespatchFlag } from "@/components/despatch-flag";
import { despatchPending } from "@/lib/jobs/despatch-flag";
import { daysSince } from "@/lib/checkin/activity";
import { AdminStepButton, DespatchForm, NoDespatchForm, PreAuditDeadlineForm, StageMoveForm } from "../job-forms";

import { ScrollToHash } from "@/components/scroll-to-hash";
import { JobPanel, JobTabBar, JobTabs } from "./job-tabs";

export const metadata: Metadata = { title: "Audit job" };

async function JobDetails({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireStaff();
  const { id } = await params;
  const job = await db.auditJob.findUnique({
    where: { id },
    include: {
      period: { select: { endsOn: true, basis: true } },
      client: {
        include: {
          signingPartners: true,
          jointManagers: JOINT_NAMED,
          senior: { select: { name: true } },
          manager: { select: { name: true } },
          assignedStaff: { include: { staff: { select: { name: true } } } },
        },
      },
      preAuditDeadlineConfirmedBy: { select: { name: true } },
      preAuditDelegatedBy: { select: { name: true } },
      preAudit: { select: { state: true, currentNumber: true } },
      despatchedBy: { select: { name: true } },
      reportAcknowledgedBy: { select: { name: true } },
      mbrsSubmittedBy: { select: { name: true } },
      timesheetReviewedBy: { select: { name: true } },
      timesheetBilledBy: { select: { name: true } },
      stageChanges: { orderBy: { at: "desc" }, include: { by: { select: { name: true } } } },
      xbrlGeneratedBy: { select: { name: true } },
      archivedBy: { select: { name: true } },
      queries: { orderBy: { raisedAt: "asc" }, include: { raisedBy: { select: { name: true } }, answeredBy: { select: { name: true } } } },
      documents: { where: { removedAt: null }, orderBy: [{ receivedOn: "asc" }, { createdAt: "asc" }], include: { receivedBy: { select: { name: true } } } },
    },
  });
  if (!job) notFound();
  await applyServiceTeamToPage(job, "AUDIT");
  // Secretarial read only the audit jobs that have reached final review.
  const secretarial = isSecretarialRole(viewer.role);
  if (secretarial && !secretarialSeesJob(job.stage)) return <NoPermission />;
  // The Form C job for the same year end. It opens by itself when final review and finalisation is done.
  const formC =
    job.client.entityType === "SDN_BHD" && job.client.services.includes("TAX")
      ? {
          job: await db.taxJob.findFirst({
            where: { clientId: job.clientId, form: "FORM_C", periodEnd: new Date(`${auditPeriodEnd(job, job.client).endsOn}T00:00:00Z`) },
            select: { id: true, stage: true },
          }),
        }
      : null;
  const toArchive = job.stage === "DESPATCH" && !job.archivedAt ? await archiveBlockers(job) : [];
  const signingPartnerIds = job.client.signingPartners.map((row) => row.partnerId);
  const assignedStaffIds = job.client.assignedStaff.map((row) => row.staffId);
  const standingStaffIds = job.client.assignedStaff.filter((row) => !row.retainedForPeriodId).map((row) => row.staffId);
  // Everyone can read a job. Only the client's team can move the stage or add notes.
  const canWork = secretarial || canViewClient(viewer, { ...job.client, assignedStaffIds });

  // A bill the Manager sent to Admin for this job and Admin has not recorded yet.
  const billWaiting = (await db.timeBilling.count({ where: { jobId: job.id, billedAt: null } })) > 0;

  const entries = await db.timesheetEntry.findMany({
    where: { jobId: job.id },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    include: { staff: { select: { id: true, name: true, role: true } } },
  });
  const asManager = canCreateAuditJob(viewer, job.client);
  const people = asManager || canAddAssistingStaff(viewer, job.client)
    ? await clientPeopleOptions({ ...job.client, signingPartnerIds, assignedStaffIds: standingStaffIds })
    : null;
  const teamChoice = people ? { seniors: people.seniors, assignable: people.assignable, seniorId: job.client.seniorId, assignedStaffIds: standingStaffIds, assistOnly: !asManager } : null;

  const move = checkStageMove(viewer, job.stage, {
    ...job.client,
    signingPartnerIds,
    assignedStaffIds,
    preAuditDelegated: job.preAuditDelegatedAt !== null,
  });
  const currentIndex = job.stage ? STAGES.indexOf(job.stage) : -1;
  const last = job.stageChanges[0];


  // Optional early Form C drafting: only during the audit's final review, for a Sdn Bhd with the Tax service, and only for the people who may do it.
  const earlyFormC = await (async () => {
    if (!job.stage || !EARLY_AUDIT_STAGES.includes(job.stage) || job.client.entityType !== "SDN_BHD" || !job.client.services.includes("TAX")) return null;
    const onTeam = job.client.seniorId === viewer.id || job.client.assignedStaff.some((row) => row.staffId === viewer.id);
    const mayStart = isManagerRole(viewer.role) ? isManagerOf(viewer.id, withJoint(job.client)) : OPERATIONAL_ROLES.includes(viewer.role) && onTeam;
    const end = auditPeriodEnd(job, job.client).endsOn;
    const existing = await db.taxJob.findFirst({ where: { clientId: job.clientId, form: "FORM_C", periodEnd: new Date(`${end}T00:00:00Z`) }, select: { id: true } });
    return mayStart || existing ? { existingId: existing?.id ?? null } : null;
  })();

  return (
    <JobTabs showAll={secretarial}>
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-4 rounded-lg border border-t-4 border-line border-t-cobalt bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <Link href={`/clients/${job.client.id}`} className="text-lg font-semibold text-navy hover:text-cobalt hover:underline">
              {job.client.name}
            </Link>
            <span className="text-sm text-navy/80">Financial year {job.year}</span>
            {!secretarial && (
              <>
                <span className="text-sm text-navy/80">
                  Manager {managerLabel(job.client.manager?.name, job.client.jointManagers) ?? "—"} · PIC {picLine(job.client.senior?.name, job.client.assignedStaff.map((row) => row.staff.name))}
                </span>
                <span className="text-sm text-navy/80">{recentWorkText(entries.map((entry) => ({ name: entry.staff.name, date: entry.date })))}</span>
              </>
            )}
          </div>
          <StatusPill tone={stageTone(job.stage)}>{stageLabel(job.stage)}</StatusPill>
          {despatchPending({ kind: "audit", stage: job.stage, despatchedAt: job.despatchedAt, noDespatch: job.noDespatch, finishedAt: job.stageChanges[0]?.at ?? job.createdAt }) && (
            <a href="#despatch"><DespatchFlag days={daysSince(job.stageChanges[0]?.at ?? job.createdAt)} /></a>
          )}
        </div>
        <div className="flex flex-wrap gap-3">
          {canWork && timesheetCategories(viewer.role).length > 0 && job.timesheetLock === "OPEN" && (
            <Link href={`/timesheet?job=${job.id}#log-entry`} className={primaryButtonClass}>
              Log time
            </Link>
          )}
          {canRecordDocuments(viewer, job.client) && (
            <a href="#documents" className={primaryButtonClass}>
              Documents received
            </a>
          )}
        </div>
        {last && (
          <span className="text-xs text-navy/80">
            Last updated by {last.by.name} at {formatDateTime(last.at)}
          </span>
        )}
        <ol className="flex flex-wrap gap-2 text-xs">
          {STAGES.map((stage, index) => (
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
              {STAGE_LABELS[stage]}
            </li>
          ))}
        </ol>
      </section>

      {!secretarial && (
      <>
      {job.stage === "PRINTING" ? (
        <div id="action" className="scroll-mt-20">
        <Card title="Printing and billing">
          <p className="mb-3 text-sm text-navy/80">
            Audit Admin prints the report and Admin raises the bill, in either order. The audit is complete when both are done.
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
                  {!closingStepDone(step, job) && canWork && (closingStepsFor(viewer.role, job).includes(step) || canDoClosingStep(viewer.role, step)) && (
                    <AdminStepButton
                      action={completeAdminStepAction.bind(null, job.id, step)}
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
        <JobPanel tab="tax">
        {(job.printedAt || job.billedAt) && (
          <Card title="Printing and billing">
            <ul className="flex flex-col gap-1 text-sm text-navy">
              {job.printedAt && <li>Printed on {formatDate(job.printedAt)}</li>}
              {job.billedAt && <li>Billed on {formatDate(job.billedAt)}</li>}
            </ul>
          </Card>
        )}
        </JobPanel>
      )}

      {job.stage !== "PRINTING" && (
      <div id="action" className="scroll-mt-20">
      <Card title="Move stage" className="border-2 !border-cobalt">
        {!canWork ? (
          <p className="rounded-md border border-line bg-alabaster px-3 py-2 text-sm text-navy/80">
            Only the client’s team can move this job’s stage.
          </p>
        ) : move.ok ? (
          <StageMoveForm
            action={moveAuditStageAction.bind(null, job.id)}
            fromStage={job.stage ?? ""}
            toLabel={STAGE_LABELS[move.to]}
            needsReviewNote={needsReviewNote(job.stage)}
            allowNoPoints
            rescue={isStageRescue(viewer.role, job.stage)}
          />
        ) : (
          <p className="rounded-md border border-line bg-alabaster px-3 py-2 text-sm text-navy/80">{move.reason}</p>
        )}
      </Card>
      </div>
      )}

      <JobTabBar />

      <JobPanel tab="overview">
        <Card title="Job overview">
          <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div><dt className="text-navy/80">Audit stage</dt><dd className="font-semibold text-navy">{stageLabel(job.stage)}</dd></div>
            <div><dt className="text-navy/80">Pre-Audit</dt><dd className="font-semibold text-navy">{job.preAudit ? `${PRE_AUDIT_STATE_LABELS[job.preAudit.state]} · version ${job.preAudit.currentNumber}` : "Not started"}</dd></div>
            <div><dt className="text-navy/80">Documents received</dt><dd className="font-semibold text-navy">{job.documents.length}</dd></div>
            <div><dt className="text-navy/80">Partner queries open</dt><dd className="font-semibold text-navy">{job.queries.filter((row) => !row.closedAt).length}</dd></div>
          </dl>
          <p className="text-sm text-navy/80">Use the sections above for the Pre-Audit, documents, notes, timesheet, tax and closing steps and history. The next action is always shown first.</p>
        </Card>
      </JobPanel>

      <JobPanel tab="progress">
      <div id="notes" className="scroll-mt-20">
        <NotesSection clientId={job.client.id} jobId={job.id} canAdd={canWork} />
      </div>
      </JobPanel>

<JobPanel tab="progress">
      <TeamCard
        action={assignJobTeamAction.bind(null, job.id)}
        choice={teamChoice}
        senior={job.client.senior?.name ?? null}
        assigned={job.client.assignedStaff.map((row) => row.staff.name)}
      />
      </JobPanel>

<JobPanel tab="preaudit">
      {!secretarial && (
        <PreAuditFinancials
          viewer={viewer}
          client={{ ...withJoint(job.client), assignedStaffIds, fyeDay: job.client.fyeDay, fyeMonth: job.client.fyeMonth }}
          year={job.year}
          periodEnd={auditPeriodEnd(job, job.client).endsOn}
        />
      )}
      </JobPanel>

<JobPanel tab="documents">
      <div id="documents" className="scroll-mt-20">
      <Card title="Documents received">
        {(!job.stage || job.stage === "DOCUMENTS_RECEIVED" || job.stage === "PRE_AUDIT") && !job.documents.some((row) => row.isAccounts) && (
          <p className="text-sm font-semibold text-gold-ink">The accounts have not been received yet.</p>
        )}
        {job.documents.length === 0 ? (
          <p className="text-sm text-navy/80">No documents recorded.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {job.documents.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm text-navy">
                <span>
                  <span className="font-semibold">{row.name}</span>
                  <span className="text-navy/80"> · received {formatDate(row.receivedOn)} by {row.receivedBy.name}</span>
                </span>
                {canRecordDocuments(viewer, job.client) && (
                  <RemoveDocumentButton action={removeAuditDocumentAction.bind(null, row.id)} name={row.name} />
                )}
              </li>
            ))}
          </ul>
        )}
        {canRecordDocuments(viewer, job.client) && <AddDocumentForm action={addAuditDocumentAction.bind(null, job.id)} today={todayInMyt()} many />}
      </Card>
      </div>
      </JobPanel>

<JobPanel tab="preaudit">
      <div id="pre-audit" className="scroll-mt-20">
      <Card title="Pre-audit deadline">
        {job.preAuditDeadline ? (
          <p className="text-sm text-navy">
            {formatDate(job.preAuditDeadline)}
            {job.preAuditDeadlineConfirmedBy && (
              <span className="text-navy/80"> · set by {job.preAuditDeadlineConfirmedBy.name}</span>
            )}
          </p>
        ) : (
          <p className="text-sm text-navy/80">Not set yet.</p>
        )}
        {canSetPreAuditDeadline(viewer, { managerId: job.client.managerId, jointManagers: job.client.jointManagers, partnerId: job.client.partnerId, signingPartnerIds }) && (
          <PreAuditDeadlineForm
            action={confirmPreAuditDeadlineAction.bind(null, job.id)}
            current={job.preAuditDeadline ? isoDate(job.preAuditDeadline) : null}
          />
        )}
        <ExtensionRequests job={job} viewer={viewer} />
        <PreAuditUpdateRequests job={job} viewer={viewer} />
      </Card>
      </div>
      </JobPanel>

<JobPanel tab="tax">
      {earlyFormC && (
        <Card title="Form C draft (optional, early)">
          {earlyFormC.existingId ? (
            <p className="text-sm text-navy">
              The Form C for this period is already open.{" "}
              <Link href={`/tax-jobs/${earlyFormC.existingId}`} className="underline">
                Open the Form C
              </Link>
            </p>
          ) : (
            <StartEarlyFormC action={startEarlyFormCAction.bind(null, job.id)} />
          )}
        </Card>
      )}
      </JobPanel>

<JobPanel tab="preaudit">
      {(job.stage === "PRE_AUDIT" || job.preAudit) && (
        <Card title="Pre-Audit">
          <p className="text-sm text-navy">
            {job.preAudit ? `${PRE_AUDIT_STATE_LABELS[job.preAudit.state]} · version ${job.preAudit.currentNumber}. ` : "Not started. "}
            The Pre-Audit is filled in by the person in charge, reviewed by the Manager and approved by the Partner. Approval moves the job to Ready.
          </p>
          <Link href={`/jobs/${job.id}/pre-audit`} className={primaryButtonClass}>
            Open the Pre-Audit
          </Link>
        </Card>
      )}
      </JobPanel>

<JobPanel tab="timesheet">
      <TimesheetCard
        viewer={viewer}
        client={job.client}
        entries={entries}
        lock={job.timesheetLock}
        target={{ jobId: job.id }}
        lockedTo={job.timeLockedTo}
      />
      </JobPanel>

<JobPanel tab="tax">
      {formC && (
        <div id="tax-job">
        <Card title="Tax job">
          <h3 className="text-sm font-semibold text-navy">Form C</h3>
          <p className="text-sm text-navy">
            {formC.job ? (
              <Link href={`/tax-jobs/${formC.job.id}`} className="font-semibold text-cobalt underline">
                Open the Form C job for this year end ({taxStageName(formC.job.stage, "FORM_C", job.client.entityType)})
              </Link>
            ) : (
              "No Form C job for this year end yet. It opens by itself when Final review and finalisation is done."
            )}
          </p>
        </Card>
        </div>
      )}
      </JobPanel>

<JobPanel tab="progress">
      {(job.queries.length > 0 || canRaiseQuery(viewer.id, job.stage, job.client)) && (
        <div id="queries" className="scroll-mt-20">
        <Card title="Partner queries">
          {job.queries.some((row) => !row.closedAt) && (
            <p className="text-sm font-semibold text-gold-ink">{job.queries.filter((row) => !row.closedAt).length} still open.</p>
          )}
          <ul className="flex flex-col divide-y divide-line">
            {job.queries.map((row) => (
              <li key={row.id} className="flex flex-col gap-2 py-3 text-sm text-navy">
                <span className="flex flex-wrap items-center gap-2">
                  <StatusPill tone={row.closedAt ? "muted" : row.answer ? "cobalt" : "gold"}>{row.closedAt ? "Closed" : row.answer ? "Answered" : "Open"}</StatusPill>
                  <span className="text-navy/80">{row.raisedBy.name} · {formatDateTime(row.raisedAt)}</span>
                </span>
                <p className="whitespace-pre-wrap font-semibold">{row.question}</p>
                {row.answer && row.answeredAt && (
                  <p className="whitespace-pre-wrap border-l-2 border-line pl-3">
                    {row.answer}
                    <span className="block text-navy/80">{row.answeredBy?.name} · {formatDateTime(row.answeredAt)}</span>
                  </p>
                )}
                {!row.closedAt && canAnswerQuery(viewer.id, job.client) && (
                  <QueryTextForm action={answerQueryAction.bind(null, row.id)} name="answer" label="Answer" button={row.answer ? "Change answer" : "Send answer"} initial={row.answer ?? ""} />
                )}
                {!row.closedAt && canCloseQuery(viewer.id, job.client) && <CloseQueryButton action={closeQueryAction.bind(null, row.id)} />}
              </li>
            ))}
          </ul>
          {canRaiseQuery(viewer.id, job.stage, job.client) && (
            <QueryTextForm action={raiseQueryAction.bind(null, job.id)} name="question" label="New query" button="Raise query" />
          )}
        </Card>
        </div>
      )}
      </JobPanel>

      </>
      )}

<JobPanel tab="tax">
      {job.stage && SECRETARIAL_STAGES.includes(job.stage) && (
        <div id="secretarial" className="scroll-mt-20">
        <Card title="Secretarial">
          <div className="flex flex-col gap-2 text-sm text-navy">
            {job.xbrlGeneratedAt ? (
              <p>
                <span className="font-semibold">XBRL generated:</span> {formatDate(job.xbrlGeneratedAt)}
                {job.xbrlGeneratedBy && <span className="text-navy/80"> · {job.xbrlGeneratedBy.name}</span>}
              </p>
            ) : (
              <>
                <p className="font-semibold text-gold-ink">XBRL not generated yet. Secretarial cannot go on to the MBRS without it.</p>
                {canRecordXbrl(viewer, job.client) && (
                  <DatedForm action={recordXbrlAction.bind(null, job.id)} label="Date generated" button="XBRL generated" today={todayInMyt()} />
                )}
              </>
            )}
          </div>
          <p className="mb-3 text-sm text-navy/80">
            The auditor provides the report and XBRL. Secretarial acknowledges both and submits the MBRS, normally after printing.
            Neither holds up the audit.
          </p>
          <ul className="flex flex-col gap-4">
            {SECRETARIAL_STEPS.map((step) => {
              const text = SECRETARIAL_STEP_LABELS[step];
              const on = step === "ACKNOWLEDGE" ? job.reportAcknowledgedAt : job.mbrsSubmittedAt;
              const by = step === "ACKNOWLEDGE" ? job.reportAcknowledgedBy : job.mbrsSubmittedBy;
              return (
                <li key={step} className="flex flex-col gap-2">
                  <span className="text-sm font-medium text-navy">
                    {text.title}:{" "}
                    {on ? (
                      <span className="font-normal">
                        {text.done} on {formatDate(on)}
                        {by && <span className="text-navy/80"> · recorded by {by.name}</span>}
                      </span>
                    ) : (
                      <span className="font-normal text-navy/80">not done yet</span>
                    )}
                  </span>
                  {!secretarialStepDone(step, job) && canRecordSecretarialFor(viewer, { ...job.client, assignedStaffIds }) && job.xbrlGeneratedAt && (step === "ACKNOWLEDGE" || job.reportAcknowledgedAt) && (
                    <AdminStepButton
                      action={completeSecretarialStepAction.bind(null, job.id, step)}
                      label={text.button}
                      dateLabel={text.dateLabel}
                      today={todayInMyt()}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
        </div>
      )}
      </JobPanel>

      {!secretarial && (
      <>
<JobPanel tab="tax">
      {job.stage === "DESPATCH" && (
        <div id="despatch" className="scroll-mt-20">
        <Card title="Despatch">
          {job.despatchedAt ? (
            <p className="text-sm text-navy">
              {job.despatchMethod === "CLIENT_COLLECTED" ? "Collected by the client" : "Despatched by the company"} on {formatDate(job.despatchedAt)}
              {job.despatchedBy && <span className="text-navy/80"> · recorded by {job.despatchedBy.name}</span>}.
            </p>
          ) : job.noDespatch ? (
            <p className="text-sm text-navy">Nothing to despatch: {job.noDespatchNote ?? "nothing is handed over"}.</p>
          ) : (
            <>
              <p className="text-sm text-navy">
                This audit is complete. Record how everything (documents, signed copies and the report) went back to the client: despatched by the company, or collected by the client, with the date. If nothing is handed over, say so. Nobody is chased, but the job shows &ldquo;Despatch not done&rdquo; until you do.
              </p>
              {canWork && canRecordDespatch(viewer.role) && (
                <div className="flex flex-col gap-4">
                  <DespatchForm action={recordDespatchAction.bind(null, job.id)} today={todayInMyt()} />
                  <NoDespatchForm action={recordNoDespatchAction.bind(null, job.id)} />
                </div>
              )}
            </>
          )}
        </Card>
        </div>
      )}
      </JobPanel>

<JobPanel tab="tax">
      {job.stage === "DESPATCH" && (
        <Card title="Archive">
          {job.archivedAt ? (
            <p className="text-sm text-navy">
              Archived on {formatDate(job.archivedAt)}
              {job.archivedBy && <span className="text-navy/80"> · {job.archivedBy.name}</span>}.
            </p>
          ) : toArchive.length > 0 ? (
            <p className="text-sm text-navy/80">Can be archived after {toArchive.join(", ")}.</p>
          ) : canArchive(viewer.role) ? (
            <ArchiveButton action={archiveAuditAction.bind(null, job.id)} />
          ) : (
            <p className="text-sm text-navy/80">Ready for Admin or Audit Admin to archive.</p>
          )}
        </Card>
      )}
      </JobPanel>

<JobPanel tab="documents">
      <CountsCard job={job} viewer={viewer} />
      </JobPanel>

      <ScrollToHash />

<JobPanel tab="history">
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
                  {stageLabel(change.fromStage)} → {stageLabel(change.toStage)}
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
      </JobPanel>
      </>
      )}
    </div>
    </JobTabs>
  );
}

export default function JobPage({ params }: PageProps<"/jobs/[id]">) {
  return (
    <PageShell title="Audit job" parent={{ label: "Jobs board", href: "/jobs" }}>
      <Suspense fallback={null}>
        <JobDetails params={params} />
      </Suspense>
    </PageShell>
  );
}
