import type { Metadata } from "next";
import Link from "next/link";
import { DatedForm } from "../../jobs/completion-forms";
import { recordMitrsAction } from "../../jobs/actions";
import { MITRS_STAGES, canRecordMitrs } from "@/lib/jobs/completion";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageShell } from "@/components/page-shell";
import { Card, DataTable, StatusPill, primaryButtonClass } from "@/components/ui";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/deadlines";
import { formatDateTime, todayInMyt } from "@/lib/format";
import {
  TAX_FORM_LABELS,
  TAX_STAGE_LABELS,
  checkTaxMove,
  daysUntil,
  dueTone,
  endOfMonthOf,
  needsTaxReviewNote,
  ordinalMonth,
  skipsPartnerReview,
  stagesFor,
} from "@/lib/tax/forms";
import { hasClosingSteps, isNilFormE, isTaxJobFinished, taxStageLabelFor, TAX_FORM_NAMES } from "@/lib/tax/forms";
import { teamOf } from "@/lib/tax/service";
import { canViewClient } from "@/lib/clients/permissions";
import { AdminStepButton, DespatchForm, JobBudgetForm, StageMoveForm, TimesheetLockButton } from "../../jobs/job-forms";
import { daysSince } from "@/lib/checkin/activity";
import { CLOSING_STEPS, CLOSING_STEP_LABELS, closingStepsFor } from "@/lib/jobs/stages";
import { canRecordDespatch } from "@/lib/jobs/despatch";
import type { TaxStage } from "@/generated/prisma/enums";
import { hasRole } from "@/lib/permissions";
import { VIEW_TIMECOST, canSetJobBudget } from "@/lib/timecost/permissions";
import { compareToBudget, formatRinggit, jobTimecost } from "@/lib/timecost/timecost";
import { BILLABLE_CATEGORIES } from "@/lib/timecost/utilisation";
import { LOCK_LABELS, canAdvanceLock, nextLock } from "@/lib/timesheet/lock";
import { NotesSection } from "../../notes/notes-section";
import { recentWorkText } from "@/lib/checkin/recent";
import { checkInTaxAction } from "../../jobs/actions";
import { CheckInButton } from "../../jobs/job-forms";
import { canCheckIn } from "@/lib/checkin/activity";
import { timesheetCategories } from "@/lib/timesheet/permissions";
import {
  advanceTaxTimesheetLockAction,
  addTaxDocumentAction,
  removeTaxDocumentAction,
  setFormEFieldsAction,
  setTaxJobBudgetAction,
  answerRevisionAction,
  moveTaxStageAction,
  completeTaxAdminStepAction,
  recordTaxDespatchAction,
  resetTaxDueDateAction,
  setRevisionDateAction,
  setTaxDueDateAction,
  setTaxExtrasAction,
} from "../actions";
import { DueDateForm, RevisionAnswerForm, RevisionDateForm, TaxExtrasForm } from "../tax-forms";
import { canRecordDocuments } from "@/lib/jobs/documents";
import { canSetFormEFields } from "@/lib/tax/permissions";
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
          assignedStaff: true,
          manager: { select: { name: true } },
          senior: { select: { name: true } },
        },
      },
      checkIns: { orderBy: { date: "desc" }, take: 20, include: { staff: { select: { name: true } } } },
      despatchedBy: { select: { name: true } },
      dueDateEditedBy: { select: { name: true } },
      documents: { where: { removedAt: null }, orderBy: [{ receivedOn: "asc" }, { createdAt: "asc" }], include: { receivedBy: { select: { name: true } } } },
      timesheetReviewedBy: { select: { name: true } },
      timesheetBilledBy: { select: { name: true } },
      mitrsUploadedBy: { select: { name: true } },
      revisionReminders: { orderBy: { month: "asc" }, include: { answeredBy: { select: { name: true } } } },
      stageChanges: { orderBy: { at: "desc" }, include: { by: { select: { name: true } } } },
    },
  });
  if (!job) notFound();

  const team = teamOf(job.client);
  // Everyone can read a tax job. Only the client's team moves it or adds notes.
  const canWork = canViewClient(viewer, { ...job.client, assignedStaffIds: team.assignedStaffIds });
  const skip = skipsPartnerReview(job.form, job.client.entityType);
  const closing = hasClosingSteps(job.form, job.client.entityType);
  const move = checkTaxMove(viewer, job.stage, team, skip, closing, job.form === "FORM_C");
  const stages = stagesFor(skip, closing);
  const label = (stage: TaxStage) => (job.form === "FORM_C" && stage === "DONE" ? "MITRS" : taxStageLabelFor(stage, closing));
  const finished = isTaxJobFinished(job);
  const currentIndex = stages.indexOf(job.stage);
  const today = todayInMyt();
  const due = job.dueDate ? job.dueDate.toISOString().slice(0, 10) : null;
  const days = due ? daysUntil(due, today) : null;
  const calculated = job.calculatedDueDate ? job.calculatedDueDate.toISOString().slice(0, 10) : null;
  const edited = Boolean(job.dueDateEditedAt);
  const formName = job.title ? `${TAX_FORM_LABELS[job.form]}: ${job.title}` : TAX_FORM_LABELS[job.form];

  const budget = {
    hours: job.budgetHours === null ? null : Number(job.budgetHours),
    cost: job.budgetCost === null ? null : Number(job.budgetCost),
  };
  // Rates are live until the timesheet is reviewed, which freezes the timecost.
  const frozen = job.timesheetLock !== "OPEN" && job.frozenHours !== null && job.frozenCost !== null;
  const timecost = frozen
    ? compareToBudget(
        { hours: Number(job.frozenHours), cost: Number(job.frozenCost), unratedHours: Number(job.frozenUnratedHours ?? 0) },
        budget,
      )
    : jobTimecost(
        (
          await db.timesheetEntry.findMany({
            where: { taxJobId: job.id, category: { in: [...BILLABLE_CATEGORIES] } },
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

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-4 rounded-lg border border-t-4 border-line border-t-cobalt bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <Link href={`/clients/${job.client.id}`} className="text-lg font-semibold text-navy hover:text-cobalt hover:underline">
              {job.client.name}
            </Link>
            <span className="text-sm text-navy/70">
              {formName} · year end {formatDate(job.periodEnd)}
            </span>
            <span className="text-sm text-navy/70">
              {TAX_FORM_NAMES[job.form]}
              {job.noticeDate && ` · notice dated ${formatDate(job.noticeDate)}`}
              {job.form === "FORM_E" &&
                isNilFormE(job.client) &&
                (job.client.hasEmployees === "NO"
                  ? " · nil return (no employees, but the company has an E number)"
                  : " · please confirm whether the company has staff")}
            </span>
            <span className="text-sm text-navy/70">
              Manager {job.client.manager?.name ?? "—"} · PIC {job.client.senior?.name ?? "—"}
            </span>
          </div>
          <StatusPill tone={finished ? "cobalt" : job.stage === "DOCS_IN" ? "muted" : "gold"}>
            {label(job.stage)}
          </StatusPill>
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
                    : "border-line bg-alabaster text-navy/60"
              }`}
            >
              {label(stage)}
            </li>
          ))}
        </ol>
        {canWork && timesheetCategories(viewer.role).length > 0 && job.timesheetLock === "OPEN" && (
          <div>
            <Link href={`/timesheet?job=tax:${job.id}#log-entry`} className={primaryButtonClass}>
              Log time
            </Link>
          </div>
        )}
        {skip && <p className="text-xs text-navy/60">This job has no Partner Review: Manager Review goes straight to {label("CLIENT_OK")}.</p>}
      </section>

      <Card title="Daily check-in">
        {canWork && canCheckIn(viewer.role) && (
          <CheckInButton
            action={checkInTaxAction.bind(null, job.id)}
            checkedIn={job.checkIns.some((row) => row.staffId === viewer.id && row.date.toISOString().slice(0, 10) === today)}
          />
        )}
        <p className="text-sm text-navy/70">{recentWorkText(job.checkIns.map((row) => ({ name: row.staff.name, date: row.date })))}</p>
      </Card>

      <div id="due-date" className="scroll-mt-20">
      <Card title="Due date">
        {due && job.dueDate ? (
          <p className="flex flex-wrap items-center gap-3 text-sm text-navy">
            <strong>{formatDate(job.dueDate)}</strong>
            {!finished && days !== null && (
              <StatusPill tone={dueTone(days)}>{days < 0 ? `${-days} days overdue` : `${days} days left`}</StatusPill>
            )}
            {edited && <span className="text-navy/70">edited by {job.dueDateEditedBy?.name ?? "—"}</span>}
          </p>
        ) : (
          <p className="text-sm text-navy/70">No due date yet. The system cannot calculate one for this form.</p>
        )}
        {edited && (
          <p className="text-sm text-navy/70">
            The system calculated {calculated ? formatDate(job.calculatedDueDate!) : "no date"}. Reason: {job.dueDateReason}
          </p>
        )}
        <DueDateForm
          action={setTaxDueDateAction.bind(null, job.id)}
          reset={resetTaxDueDateAction.bind(null, job.id)}
          current={due ?? ""}
          canReset={edited && Boolean(calculated)}
        />
      </Card>
      </div>

      {job.form === "CP204" && (
        <Card title="Revise the estimate?">
          <p className="mb-3 text-sm text-navy/70">
            A CP204 estimate can be revised in the 6th, 9th and 11th month of the basis period. Ask the client before each one,
            then record the answer. Set the date you want their answer by.
          </p>
          <ul className="flex flex-col gap-4">
            {job.revisionReminders.map((reminder) => {
              const dueOn = reminder.dueOn.toISOString().slice(0, 10);
              const left = daysUntil(dueOn, today);
              const passed = endOfMonthOf(reminder.calculatedDueOn.toISOString().slice(0, 10)) < today;
              const notYet = reminder.opensOn.toISOString().slice(0, 10) > today;
              return (
                <li key={reminder.id} className="flex flex-col gap-2 border-b border-line pb-4 last:border-0 last:pb-0">
                  <div className="flex flex-wrap items-center gap-3 text-sm text-navy">
                    <strong>{ordinalMonth(reminder.month)}</strong>
                    <span>answer wanted by {formatDate(reminder.dueOn)}</span>
                    {reminder.status === "OPEN" && passed ? (
                      <StatusPill tone="muted">Month passed</StatusPill>
                    ) : reminder.status === "OPEN" && notYet ? (
                      <StatusPill tone="muted">Opens {formatDate(reminder.opensOn)}</StatusPill>
                    ) : reminder.status === "OPEN" ? (
                      <StatusPill tone={dueTone(left)}>{left < 0 ? `${-left} days overdue` : `${left} days left`}</StatusPill>
                    ) : (
                      <StatusPill tone="cobalt">{reminder.status === "REVISED" ? "Revised" : "No change"}</StatusPill>
                    )}
                    {reminder.answeredBy && <span className="text-navy/70">by {reminder.answeredBy.name}</span>}
                  </div>
                  {reminder.status === "OPEN" && !passed && canAnswerRevision(viewer.role) && (
                    <div className="flex flex-wrap items-end gap-4">
                      <RevisionDateForm action={setRevisionDateAction.bind(null, reminder.id)} current={dueOn} />
                      {!notYet && (
                        <>
                          <RevisionAnswerForm action={answerRevisionAction.bind(null, reminder.id)} answer="REVISED" label="Client will revise" />
                          <RevisionAnswerForm action={answerRevisionAction.bind(null, reminder.id)} answer="NO_CHANGE" label="No change" />
                        </>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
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

      {job.form === "FORM_C" && (
        <div id={job.stage === "FILED" ? "action" : "mitrs"} className="scroll-mt-20">
        <Card title="MITRS (last step)">
          {job.mitrsUploadedAt ? (
            <p className="text-sm text-navy">
              Submitted on {formatDate(job.mitrsUploadedAt)}
              {job.mitrsUploadedBy && <span className="text-navy/60"> · {job.mitrsUploadedBy.name}</span>}.
            </p>
          ) : MITRS_STAGES.includes(job.stage) ? (
            canRecordMitrs(viewer, job.client) ? (
              <DatedForm action={recordMitrsAction.bind(null, job.id)} label="Date of submission" button="MITRS submitted" today={todayInMyt()} />
            ) : (
              <p className="text-sm text-navy/70">Waiting for the person in charge to submit to MITRS.</p>
            )
          ) : (
            <p className="text-sm text-navy/70">Submit to MITRS after the Form C is filed. The job is finished once its date is recorded.</p>
          )}
        </Card>
        </div>
      )}

      {job.form === "FORM_E" && (
        <Card title="Company staff">
          <FormEFieldsForm
            action={setFormEFieldsAction.bind(null, job.client.id)}
            defaults={{ hasEmployees: job.client.hasEmployees, employerENo: job.client.employerENo ?? "", formEService: job.client.formEService ?? "" }}
            canEdit={canSetFormEFields(viewer, team)}
          />
        </Card>
      )}

      <div id="documents" className="scroll-mt-20">
      <Card title="Documents received">
        {job.documents.length === 0 ? (
          <p className="text-sm text-navy/70">
            {job.docsReceivedAt ? `Marked received ${formatDate(job.docsReceivedAt)}. No documents listed.` : "No documents recorded."}
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {job.documents.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm text-navy">
                <span>
                  <span className="font-semibold">{row.name}</span>
                  <span className="text-navy/60"> · received {formatDate(row.receivedOn)} by {row.receivedBy.name}</span>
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

      <Card title="Timesheet lock">
        <p className="text-sm text-navy">
          Status: <strong>{LOCK_LABELS[job.timesheetLock]}</strong>
          {job.timesheetLock === "OPEN" && <span className="text-navy/60"> · time can still be logged to this job</span>}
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
            action={advanceTaxTimesheetLockAction.bind(null, job.id)}
            label={lockTo === "REVIEWED" ? "Mark timesheet Reviewed (locks entries)" : "Mark timesheet Billed"}
          />
        )}
      </Card>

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
          Actual is Work and Overtime logged to this tax job. Training/CPD is excluded.
          {frozen && " Frozen when the timesheet was reviewed."}
        </p>
        {showCost && timecost.unratedHours > 0 && (
          <p className="self-start rounded-md border border-gold/40 bg-gold/15 px-3 py-2 text-sm font-medium text-gold-ink">
            {timecost.unratedHours} hours are from staff with no hourly rate and are not in the timecost.
          </p>
        )}
        {canSetJobBudget(viewer, job.client) && (
          <JobBudgetForm
            action={setTaxJobBudgetAction.bind(null, job.id)}
            budgetHours={job.budgetHours?.toString() ?? ""}
            budgetCost={job.budgetCost?.toFixed(2) ?? ""}
          />
        )}
      </section>

      {job.stage === "DESPATCH" && (
        <div id="action" className="scroll-mt-20">
        <Card title="Client sign and despatch">
          {job.despatchedAt ? (
            <p className="text-sm text-navy">
              Despatched on {formatDate(job.despatchedAt)}
              {job.despatchedBy && <span className="text-navy/60"> · recorded by {job.despatchedBy.name}</span>}. This tax job is complete.
            </p>
          ) : (
            <>
              <p className="text-sm text-navy">
                Waiting for the person in charge to confirm the signed report was despatched
                {" "}
                ({daysSince(job.stageChanges[0]?.at ?? job.createdAt)} {daysSince(job.stageChanges[0]?.at ?? job.createdAt) === 1 ? "day" : "days"} so far).
              </p>
              {canWork && canRecordDespatch(viewer.role) && (
                <DespatchForm action={recordTaxDespatchAction.bind(null, job.id)} today={todayInMyt()} />
              )}
            </>
          )}
        </Card>
        </div>
      )}

      {job.stage === "PRINTING" ? (
        <div id="action" className="scroll-mt-20">
        <Card title="Printing and billing">
          <p className="mb-3 text-sm text-navy/70">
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
                    {on ? <span className="font-normal">{text.done} on {formatDate(on)}</span> : <span className="font-normal text-navy/70">not done yet</span>}
                  </span>
                  {closingStepsFor(viewer.role, job).includes(step) && (
                    <AdminStepButton
                      action={completeTaxAdminStepAction.bind(null, job.id, step)}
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
      <div id={job.stage === "DESPATCH" || (job.form === "FORM_C" && job.stage === "FILED") ? "move-stage" : "action"} className="scroll-mt-20">
      <Card title="Move stage">
        {!canWork ? (
          <p className="rounded-md border border-line bg-alabaster px-3 py-2 text-sm text-navy/70">
            Only the client’s team can move this job’s stage.
          </p>
        ) : move.ok ? (
          <StageMoveForm
            action={moveTaxStageAction.bind(null, job.id)}
            fromStage={job.stage}
            toLabel={label(move.to)}
            needsReviewNote={needsTaxReviewNote(job.stage)}
          />
        ) : (
          <p className="rounded-md border border-line bg-alabaster px-3 py-2 text-sm text-navy/70">{move.reason}</p>
        )}
      </Card>
      </div>
      )}

      <ScrollToHash />

      <NotesSection clientId={job.client.id} canAdd={canWork} />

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
                  {change.fromStage ? TAX_STAGE_LABELS[change.fromStage] : "—"} → {TAX_STAGE_LABELS[change.toStage]}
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

export default function TaxJobPage({ params }: PageProps<"/tax-jobs/[id]">) {
  return (
    <PageShell title="Tax job" parent={{ label: "Tax jobs", href: "/tax-jobs" }}>
      <Suspense fallback={null}>
        <TaxJobDetails params={params} />
      </Suspense>
    </PageShell>
  );
}
