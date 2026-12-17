import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActivityBadge } from "@/components/activity-badge";
import { PageShell } from "@/components/page-shell";
import { Card, DataTable, StatusPill } from "@/components/ui";
import { canCheckIn, lastActivity } from "@/lib/checkin/activity";
import { canViewClient } from "@/lib/clients/permissions";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { TAX_STAGE_LABELS, periodEndFor } from "@/lib/tax/forms";
import { formatDate, isoDate } from "@/lib/deadlines";
import { formatDateTime, todayInMyt } from "@/lib/format";
import { canConfirmPreAuditDeadline, canSetPreAuditDeadline } from "@/lib/jobs/deadline";
import { clientPeopleOptions } from "@/lib/clients/queries";
import { canCreateAuditJob } from "@/lib/jobs/service";
import { canViewTimesheetOf } from "@/lib/timesheet/visibility";
import { stageTone } from "@/lib/status-tones";
import { canRecordDespatch } from "@/lib/jobs/despatch";
import { canRecordSecretarial } from "@/lib/jobs/secretarial";
import { archiveBlockers, canArchive, canRecordXbrl } from "@/lib/jobs/completion";
import { canRecordDocuments } from "@/lib/jobs/documents";
import { primaryButtonClass } from "@/components/ui";
import { canCreateTaxJob } from "@/lib/tax/permissions";
import { createTaxJobAction } from "../../tax-jobs/actions";
import { OpenFormCButton } from "../../tax-jobs/tax-forms";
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
  closingStepDone,
  closingStepsFor,
  needsReviewNote,
  secretarialStepDone,
  stageLabel,
} from "@/lib/jobs/stages";
import { hasRole } from "@/lib/permissions";
import { VIEW_TIMECOST, canSetJobBudget } from "@/lib/timecost/permissions";
import { compareToBudget, formatRinggit, jobTimecost } from "@/lib/timecost/timecost";
import { BILLABLE_CATEGORIES } from "@/lib/timecost/utilisation";
import { LOCK_LABELS, canAdvanceLock, nextLock } from "@/lib/timesheet/lock";
import {
  addAuditDocumentAction,
  advanceTimesheetLockAction,
  assignJobTeamAction,
  markTimeBilledAction,
  sendTimeForBillingAction,
  archiveAuditAction,
  recordXbrlAction,
  answerQueryAction,
  closeQueryAction,
  raiseQueryAction,
  removeAuditDocumentAction,
  checkInAction,
  completeAdminStepAction,
  completeSecretarialStepAction,
  delegatePreAuditAction,
  recordDespatchAction,
  confirmPreAuditDeadlineAction,
  moveAuditStageAction,
  setJobBudgetAction,
} from "../actions";
import { AddDocumentForm, RemoveDocumentButton } from "../document-forms";
import { CloseQueryButton, QueryTextForm } from "../query-forms";
import { ArchiveButton, DatedForm } from "../completion-forms";
import { NotesSection } from "../../notes/notes-section";
import { CATEGORY_LABELS, timesheetCategories } from "@/lib/timesheet/permissions";
import { CountsCard, ExtensionRequests } from "./job-batch";
import { AdminStepButton, CheckInButton, DespatchForm, JobBudgetForm, JobTeamForm, PreAuditDeadlineForm, StageMoveForm, TimesheetLockButton } from "../job-forms";

import { ScrollToHash } from "@/components/scroll-to-hash";

export const metadata: Metadata = { title: "Audit job" };

async function JobDetails({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireStaff();
  const { id } = await params;
  const job = await db.auditJob.findUnique({
    where: { id },
    include: {
      client: {
        include: {
          signingPartners: true,
          senior: { select: { name: true } },
          assignedStaff: { include: { staff: { select: { name: true } } } },
        },
      },
      timeBillings: { orderBy: { upTo: "desc" }, include: { sentBy: { select: { name: true } }, billedBy: { select: { name: true } } } },
      preAuditDeadlineConfirmedBy: { select: { name: true } },
      preAuditDelegatedBy: { select: { name: true } },
      despatchedBy: { select: { name: true } },
      reportAcknowledgedBy: { select: { name: true } },
      mbrsSubmittedBy: { select: { name: true } },
      timesheetReviewedBy: { select: { name: true } },
      timesheetBilledBy: { select: { name: true } },
      stageChanges: { orderBy: { at: "desc" }, include: { by: { select: { name: true } } } },
      checkIns: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
      xbrlGeneratedBy: { select: { name: true } },
      archivedBy: { select: { name: true } },
      queries: { orderBy: { raisedAt: "asc" }, include: { raisedBy: { select: { name: true } }, answeredBy: { select: { name: true } } } },
      documents: { where: { removedAt: null }, orderBy: [{ receivedOn: "asc" }, { createdAt: "asc" }], include: { receivedBy: { select: { name: true } } } },
    },
  });
  if (!job) notFound();
  // The Form C job for the same year end, opened when the audit completes.
  // The client's Manager may open it early, from any stage; it opens by itself when the audit completes.
  const formC =
    job.client.entityType === "SDN_BHD" && job.client.services.includes("TAX")
      ? {
          job: await db.taxJob.findFirst({
            where: { clientId: job.clientId, form: "FORM_C", periodEnd: new Date(`${periodEndFor("FORM_C", job.year, job.client)}T00:00:00Z`) },
            select: { id: true, stage: true },
          }),
        }
      : null;
  const toArchive = job.stage === "DESPATCH" && !job.archivedAt ? await archiveBlockers(job) : [];
  const signingPartnerIds = job.client.signingPartners.map((row) => row.partnerId);
  const assignedStaffIds = job.client.assignedStaff.map((row) => row.staffId);
  // Everyone can read a job. Only the client's team can check in, move the stage or add notes.
  const canWork = canViewClient(viewer, { ...job.client, assignedStaffIds });

  const entries = await db.timesheetEntry.findMany({
    where: { jobId: job.id },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    include: { staff: { select: { id: true, name: true, role: true } } },
  });
  const visibleEntries = entries.filter((entry) => canViewTimesheetOf(viewer, entry.staff));
  const people = canCreateAuditJob(viewer, job.client)
    ? await clientPeopleOptions({ ...job.client, signingPartnerIds, assignedStaffIds })
    : null;
  const teamChoice = people ? { seniors: people.seniors, assignable: people.assignable, seniorId: job.client.seniorId, assignedStaffIds } : null;

  const move = checkStageMove(viewer, job.stage, {
    ...job.client,
    signingPartnerIds,
    preAuditDelegated: job.preAuditDelegatedAt !== null,
  });
  const currentIndex = job.stage ? STAGES.indexOf(job.stage) : -1;
  const last = job.stageChanges[0];
  const todaysCheckIns = await db.jobCheckIn.findMany({
    where: { jobId: job.id, date: new Date(todayInMyt()) },
    orderBy: { createdAt: "asc" },
    select: { staffId: true, staff: { select: { name: true } } },
  });
  const budget = {
    hours: job.budgetHours === null ? null : Number(job.budgetHours),
    cost: job.budgetCost === null ? null : Number(job.budgetCost),
  };
  // Rates are live until the timesheet is reviewed, which freezes the timecost (WORKFLOW.md §10).
  const frozen = job.timesheetLock !== "OPEN" && job.frozenHours !== null && job.frozenCost !== null;
  const timecost = frozen
    ? compareToBudget(
        {
          hours: Number(job.frozenHours),
          cost: Number(job.frozenCost),
          unratedHours: Number(job.frozenUnratedHours ?? 0),
        },
        budget,
      )
    : jobTimecost(
        (
          await db.timesheetEntry.findMany({
            where: { jobId: job.id, category: { in: [...BILLABLE_CATEGORIES] } },
            select: { hours: true, staff: { select: { hourlyRate: true } } },
          })
        ).map((row) => ({
          hours: Number(row.hours),
          rate: row.staff.hourlyRate === null ? null : Number(row.staff.hourlyRate),
        })),
        budget,
      );
  const lockTo = nextLock(job.timesheetLock);
  const showCost = hasRole(viewer.role, VIEW_TIMECOST);
  const activity = lastActivity([job.createdAt, job.checkIns[0]?.createdAt, last?.at]) ?? job.createdAt;

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-4 rounded-lg border border-t-4 border-line border-t-cobalt bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <Link href={`/clients/${job.client.id}`} className="text-lg font-semibold text-navy hover:text-cobalt hover:underline">
              {job.client.name}
            </Link>
            <span className="text-sm text-navy/70">Financial year {job.year}</span>
          </div>
          <StatusPill tone={stageTone(job.stage)}>{stageLabel(job.stage)}</StatusPill>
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
          {formC && !formC.job && job.client.managerId === viewer.id && (
            <a href="#tax-job" className={primaryButtonClass}>
              Open Tax Job
            </a>
          )}
        </div>
        {last && (
          <span className="text-xs text-navy/70">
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
                    : "border-line bg-alabaster text-navy/60"
              }`}
            >
              {STAGE_LABELS[stage]}
            </li>
          ))}
        </ol>
      </section>

      {job.stage === "PRINTING" ? (
        <div id="action" className="scroll-mt-20">
        <Card title="Printing and billing">
          <p className="mb-3 text-sm text-navy/70">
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
                    {on ? <span className="font-normal">{text.done} on {formatDate(on)}</span> : <span className="font-normal text-navy/70">not done yet</span>}
                  </span>
                  {!closingStepDone(step, job) && canWork && closingStepsFor(viewer.role, job).includes(step) && (
                    <AdminStepButton
                      action={completeAdminStepAction.bind(null, job.id, step)}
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

      {job.stage !== "PRINTING" && (
      <div id="action" className="scroll-mt-20">
      <Card title="Move stage" className="border-2 !border-cobalt">
        {!canWork ? (
          <p className="rounded-md border border-line bg-alabaster px-3 py-2 text-sm text-navy/70">
            Only the client’s team can move this job’s stage.
          </p>
        ) : move.ok ? (
          <StageMoveForm
            action={moveAuditStageAction.bind(null, job.id)}
            fromStage={job.stage ?? ""}
            toLabel={STAGE_LABELS[move.to]}
            needsReviewNote={needsReviewNote(job.stage)}
          />
        ) : (
          <p className="rounded-md border border-line bg-alabaster px-3 py-2 text-sm text-navy/70">{move.reason}</p>
        )}
      </Card>
      </div>
      )}

      <div id="notes" className="scroll-mt-20">
        <NotesSection clientId={job.client.id} jobId={job.id} canAdd={canWork} />
      </div>

      <div id="people" className="scroll-mt-20">
      <Card title="Who handles it">
        {teamChoice ? (
          <JobTeamForm action={assignJobTeamAction.bind(null, job.id)} team={teamChoice} />
        ) : (
          <p className="text-sm text-navy">
            Person in charge: <span className="font-semibold">{job.client.senior?.name ?? "not assigned"}</span>
            <span className="block">
              Assisting staff: {job.client.assignedStaff.map((row) => row.staff.name).join(", ") || "none"}
            </span>
          </p>
        )}
      </Card>
      </div>

      <div id="documents" className="scroll-mt-20">
      <Card title="Documents received">
        {(!job.stage || job.stage === "DOCUMENTS_RECEIVED" || job.stage === "PRE_AUDIT") && !job.documents.some((row) => row.isAccounts) && (
          <p className="text-sm font-semibold text-gold-ink">The accounts have not been received yet.</p>
        )}
        {job.documents.length === 0 ? (
          <p className="text-sm text-navy/70">No documents recorded.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {job.documents.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm text-navy">
                <span>
                  <span className="font-semibold">{row.name}</span>
                  <span className="text-navy/60"> · received {formatDate(row.receivedOn)} by {row.receivedBy.name}</span>
                </span>
                {canRecordDocuments(viewer, job.client) && (
                  <RemoveDocumentButton action={removeAuditDocumentAction.bind(null, row.id)} name={row.name} />
                )}
              </li>
            ))}
          </ul>
        )}
        {canRecordDocuments(viewer, job.client) && <AddDocumentForm action={addAuditDocumentAction.bind(null, job.id)} today={todayInMyt()} />}
      </Card>
      </div>

      <div id="pre-audit" className="scroll-mt-20">
      <Card title="Pre-audit deadline">
        {job.preAuditDeadline ? (
          <p className="text-sm text-navy">
            {formatDate(job.preAuditDeadline)}
            {job.preAuditDeadlineConfirmedBy && (
              <span className="text-navy/60"> · set by {job.preAuditDeadlineConfirmedBy.name}</span>
            )}
          </p>
        ) : (
          <p className="text-sm text-navy/60">Not set yet.</p>
        )}
        {canSetPreAuditDeadline(viewer, { managerId: job.client.managerId, partnerId: job.client.partnerId, signingPartnerIds }) && (
          <PreAuditDeadlineForm
            action={confirmPreAuditDeadlineAction.bind(null, job.id)}
            current={job.preAuditDeadline ? isoDate(job.preAuditDeadline) : null}
          />
        )}
        <ExtensionRequests job={job} viewer={viewer} />
      </Card>
      </div>

      {job.stage === "PRE_AUDIT" && (
        <Card title="Pre-audit sign-off">
          {job.preAuditDelegatedAt ? (
            <p className="text-sm text-navy">
              The Partner has handed this approval to the Manager
              {job.preAuditDelegatedBy && <span className="text-navy/60"> · by {job.preAuditDelegatedBy.name}</span>}. The Manager can now
              approve it.
            </p>
          ) : (
            <p className="text-sm text-navy">
              The Partner signs off the pre-audit. When the Partner would rather not look at this one, they can hand the approval to the
              Manager.
            </p>
          )}
          {!job.preAuditDelegatedAt &&
            canConfirmPreAuditDeadline(viewer, { partnerId: job.client.partnerId, signingPartnerIds }) && (
              <TimesheetLockButton
                action={delegatePreAuditAction.bind(null, job.id)}
                label="Let the Manager approve this one"
              />
            )}
        </Card>
      )}

      <div id="timesheet" className="scroll-mt-20">
      <Card title="Timesheet on this job">
        {visibleEntries.length === 0 ? (
          <p className="text-sm text-navy/70">{entries.length === 0 ? "No time logged yet." : "No entries you can read."}</p>
        ) : (
          <div className="max-h-80 overflow-auto">
            <DataTable>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Who</th>
                  <th>Category</th>
                  <th>Hours</th>
                  <th>What was done</th>
                </tr>
              </thead>
              <tbody>
                {visibleEntries.map((entry) => (
                  <tr key={entry.id}>
                    <td className="whitespace-nowrap">{formatDate(entry.date)}</td>
                    <td>{entry.staff.name}</td>
                    <td>{CATEGORY_LABELS[entry.category]}</td>
                    <td>{entry.hours.toString()}</td>
                    <td className="whitespace-pre-wrap">{entry.note ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </div>
        )}
        {entries.length > 0 && (
          <p className="text-sm text-navy">
            Total logged on this job: <strong>{Math.round(entries.reduce((sum, entry) => sum + Number(entry.hours), 0) * 100) / 100} h</strong>
          </p>
        )}
        {job.timeBillings.length > 0 && (
          <ul className="flex flex-col divide-y divide-line border-t border-line text-sm text-navy">
            {job.timeBillings.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <span>
                  <span className="font-semibold">
                    {Number(row.hours)} h up to {formatDate(row.upTo)}
                  </span>
                  <span className="text-navy/60"> · locked and sent by {row.sentBy.name}</span>
                  <span className="block">
                    {row.billedAt ? `Billed on ${formatDate(row.billedAt)}${row.billedBy ? ` by ${row.billedBy.name}` : ""}` : "Waiting for Admin to bill"}
                  </span>
                </span>
                {!row.billedAt && canAdvanceLock(viewer, job.client, "BILLED") && (
                  <TimesheetLockButton action={markTimeBilledAction.bind(null, row.id)} label="Mark billed" />
                )}
              </li>
            ))}
          </ul>
        )}
        {job.timesheetLock === "OPEN" && canAdvanceLock(viewer, job.client, "REVIEWED") && (
          <>
            <p className="text-sm text-navy/70">Locks time dated up to today and tells Admin to bill it. Time for later days can still be logged.</p>
            <TimesheetLockButton action={sendTimeForBillingAction.bind(null, job.id)} label="Lock up to today and send to Admin" />
          </>
        )}

        <div className="flex flex-col gap-2 border-t border-line pt-4">
          <p className="text-sm text-navy">
            Whole job: <strong>{LOCK_LABELS[job.timesheetLock]}</strong>
            {job.timesheetLock === "OPEN" && <span className="text-navy/60"> · close it only when no more time will be logged</span>}
          </p>
          {job.timesheetReviewedBy && job.timesheetReviewedAt && (
            <p className="text-sm text-navy/70">
              Reviewed by {job.timesheetReviewedBy.name} at {formatDateTime(job.timesheetReviewedAt)}
            </p>
          )}
          {job.timesheetBilledBy && job.timesheetBilledAt && (
            <p className="text-sm text-navy/70">
              Billed by {job.timesheetBilledBy.name} at {formatDateTime(job.timesheetBilledAt)}
            </p>
          )}
          {lockTo && canAdvanceLock(viewer, job.client, lockTo) && (
            <TimesheetLockButton
              action={advanceTimesheetLockAction.bind(null, job.id)}
              label={lockTo === "REVIEWED" ? "Close timesheet for the whole job" : "Mark whole job Billed"}
            />
          )}
        </div>
      </Card>
      </div>

      {formC && (
        <div id="tax-job">
        <Card title="Open Tax Job">
          <h3 className="text-sm font-semibold text-navy">Form C</h3>
          <p className="text-sm text-navy">
            {formC.job ? (
              <Link href={`/tax-jobs/${formC.job.id}`} className="font-semibold text-cobalt underline">
                Open the Form C job for this year end ({TAX_STAGE_LABELS[formC.job.stage]})
              </Link>
            ) : (
              "No Form C job for this year end yet. It opens by itself when the audit completes."
            )}
          </p>
          {!formC.job && canCreateTaxJob(viewer, { ...job.client, assignedStaffIds: job.client.assignedStaff.map((row) => row.staffId) }) && (
            <OpenFormCButton action={createTaxJobAction.bind(null, job.clientId)} year={job.year} />
          )}
        </Card>
        </div>
      )}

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
                  <span className="text-navy/60">{row.raisedBy.name} · {formatDateTime(row.raisedAt)}</span>
                </span>
                <p className="whitespace-pre-wrap font-semibold">{row.question}</p>
                {row.answer && row.answeredAt && (
                  <p className="whitespace-pre-wrap border-l-2 border-line pl-3">
                    {row.answer}
                    <span className="block text-navy/60">{row.answeredBy?.name} · {formatDateTime(row.answeredAt)}</span>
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

      {job.stage && SECRETARIAL_STAGES.includes(job.stage) && (
        <div id="secretarial" className="scroll-mt-20">
        <Card title="Secretarial">
          <div className="flex flex-col gap-2 text-sm text-navy">
            {job.xbrlGeneratedAt ? (
              <p>
                <span className="font-semibold">XBRL generated:</span> {formatDate(job.xbrlGeneratedAt)}
                {job.xbrlGeneratedBy && <span className="text-navy/60"> · {job.xbrlGeneratedBy.name}</span>}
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
          <p className="mb-3 text-sm text-navy/70">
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
                        {by && <span className="text-navy/60"> · recorded by {by.name}</span>}
                      </span>
                    ) : (
                      <span className="font-normal text-navy/70">not done yet</span>
                    )}
                  </span>
                  {!secretarialStepDone(step, job) && canWork && canRecordSecretarial(viewer.role) && job.xbrlGeneratedAt && (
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

      {job.stage === "DESPATCH" && (
        <div id="despatch" className="scroll-mt-20">
        <Card title="Despatch">
          {job.despatchedAt ? (
            <p className="text-sm text-navy">
              Despatched on {formatDate(job.despatchedAt)}
              {job.despatchedBy && <span className="text-navy/60"> · recorded by {job.despatchedBy.name}</span>}.
            </p>
          ) : (
            <>
              <p className="text-sm text-navy">This audit is complete. The person in charge may note the date the signed report went out.</p>
              {canWork && canRecordDespatch(viewer.role) && (
                <DespatchForm action={recordDespatchAction.bind(null, job.id)} today={todayInMyt()} />
              )}
            </>
          )}
        </Card>
        </div>
      )}

      {job.stage === "DESPATCH" && (
        <Card title="Archive">
          {job.archivedAt ? (
            <p className="text-sm text-navy">
              Archived on {formatDate(job.archivedAt)}
              {job.archivedBy && <span className="text-navy/60"> · {job.archivedBy.name}</span>}.
            </p>
          ) : toArchive.length > 0 ? (
            <p className="text-sm text-navy/70">Can be archived after {toArchive.join(", ")}.</p>
          ) : canArchive(viewer.role) ? (
            <ArchiveButton action={archiveAuditAction.bind(null, job.id)} />
          ) : (
            <p className="text-sm text-navy/70">Ready for Admin or Audit Admin to archive.</p>
          )}
        </Card>
      )}

      <Card
        title={
          <span className="flex flex-wrap items-center justify-between gap-2">
            Daily check-in
            <ActivityBadge lastActivity={activity} />
          </span>
        }
      >
        {canWork && canCheckIn(viewer.role) && (
          <CheckInButton
            action={checkInAction.bind(null, job.id)}
            checkedIn={todaysCheckIns.some((row) => row.staffId === viewer.id)}
          />
        )}
        <p className="text-sm text-navy/70">
          {todaysCheckIns.length > 0
            ? `Working on this today: ${todaysCheckIns.map((row) => row.staff.name).join(", ")}`
            : "No one has worked on this today."}
        </p>
      </Card>

      <CountsCard job={job} viewer={viewer} />

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-navy/70">Budget vs actual</h2>
        <DataTable className="max-w-2xl">
          <thead>
            <tr>
              <th />
              <th>Budget</th>
              <th>Actual</th>
              <th>Variance</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="text-navy/70">Hours</td>
              <td>{timecost.budgetHours ?? "—"}</td>
              <td>{timecost.hours}</td>
              <td>
                <Variance value={timecost.hoursVariance} format={(hours) => `${hours} h`} />
              </td>
            </tr>
            {showCost && (
              <tr>
                <td className="text-navy/70">Timecost</td>
                <td>{timecost.budgetCost === null ? "—" : formatRinggit(timecost.budgetCost)}</td>
                <td>{formatRinggit(timecost.cost)}</td>
                <td>
                  <Variance value={timecost.costVariance} format={formatRinggit} />
                </td>
              </tr>
            )}
          </tbody>
        </DataTable>
        <p className="text-sm text-navy/70">
          Actual is Work, Overtime and count time logged to this job. Training/CPD is excluded.
          {frozen && " Frozen when the timesheet was reviewed."}
        </p>
        {showCost && timecost.unratedHours > 0 && (
          <p className="self-start rounded-md border border-gold/40 bg-gold/15 px-3 py-2 text-sm font-medium text-gold-ink">
            {timecost.unratedHours} hours are from staff with no hourly rate and are not in the timecost.
          </p>
        )}
        {canSetJobBudget(viewer, job.client) && (
          <JobBudgetForm
            action={setJobBudgetAction.bind(null, job.id)}
            budgetHours={job.budgetHours?.toString() ?? ""}
            budgetCost={job.budgetCost?.toFixed(2) ?? ""}
          />
        )}
      </section>

      <ScrollToHash />

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-navy/70">History</h2>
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
                <td colSpan={7} className="text-navy/70">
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

function Variance({ value, format }: { value: number | null; format: (value: number) => string }) {
  if (value === null) return <span className="text-navy/60">No budget</span>;
  if (value > 0) return <StatusPill tone="alert">{format(value)} over</StatusPill>;
  if (value < 0) return <StatusPill tone="cobalt">{format(-value)} under</StatusPill>;
  return <StatusPill tone="cobalt">On budget</StatusPill>;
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
