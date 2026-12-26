"use client";

import { useEffect, useRef, useState } from "react";
import { FieldError, FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";
import { TeamFields, type TeamChoice } from "./team-fields";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;


function useResetOnSuccess(state: FormState) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) ref.current?.reset();
  }, [state]);
  return ref;
}

export function StageMoveForm({
  action,
  fromStage,
  toLabel,
  needsReviewNote,
  allowNoPoints,
  submission,
  rescue,
  reconcile,
}: {
  action: Action;
  fromStage: string;
  toLabel: string;
  needsReviewNote: boolean;
  // Offers "No review points" in place of a typed note.
  allowNoPoints?: boolean;
  // Given when this move is the submission of a tax form: its date is recorded.
  submission?: { today: string };
  // Master Admin moving the job for the staff who normally would: a reason is needed and goes in the audit log.
  rescue?: boolean;
  // Enterprise and sole proprietor Form B at the hand-over to Manager review.
  reconcile?: boolean;
}) {
  const [state, onSubmit, pending] = useFormAction(action);
  const ref = useResetOnSuccess(state);
  const span = "md:col-span-2";
  const [noPoints, setNoPoints] = useState(false);

  return (
    <form
      ref={ref}
      onSubmit={onSubmit}
      onReset={() => setNoPoints(false)}
      className="grid max-w-4xl grid-cols-1 gap-4 md:grid-cols-2"
    >
      <input type="hidden" name="fromStage" value={fromStage} />
      {submission && (
        <>
          <label className={labelClass}>
            Date submitted
            <input name="submittedOn" type="date" required defaultValue={submission.today} max={submission.today} className={`${inputClass} !w-48`} />
            <FieldError state={state} name="submittedOn" />
          </label>
          <span />
        </>
      )}
      <div className={`flex flex-col gap-2 ${span}`}>
        <label className={labelClass}>
          {submission ? "Note (optional)" : "Progress note (optional)"}
          <textarea
            name="progressNote"
            rows={2}
            className={inputClass}
          />
          <FieldError state={state} name="progressNote" />
        </label>
      </div>
      <label className={labelClass}>
        Hours (optional, goes to your timesheet)
        <input name="hours" type="number" inputMode="decimal" step="0.25" min="0" className={`${inputClass} !w-32`} />
        <FieldError state={state} name="hours" />
      </label>
      {!submission && (
        <label className={labelClass}>
          Next action (optional)
          <input name="nextAction" className={inputClass} />
          <FieldError state={state} name="nextAction" />
        </label>
      )}
      {needsReviewNote && (
        <div className={`flex flex-col gap-2 ${span}`}>
          {allowNoPoints && (
            <label className="flex items-center gap-2 text-sm text-navy">
              <input type="checkbox" name="noReviewPoints" checked={noPoints} onChange={(event) => setNoPoints(event.target.checked)} className="h-4 w-4" />
              No review points
            </label>
          )}
          <label className={labelClass}>
            {noPoints ? "Review note (not needed)" : "Review note (required)"}
            <textarea name="reviewNote" rows={3} required={!noPoints} disabled={noPoints} className={inputClass} />
            <FieldError state={state} name="reviewNote" />
          </label>
        </div>
      )}
      {reconcile && (
        <div className={span}>
          <label className="flex items-start gap-2 text-sm text-navy">
            <input type="checkbox" name="reconciled" className="mt-1 h-4 w-4" />I confirm the figures in this return were reconciled to the client&rsquo;s books and records.
          </label>
          <FieldError state={state} name="reconciled" />
        </div>
      )}
      {rescue && (
        <label className={`${labelClass} ${span}`}>
          Why are you moving this job for the staff? (required, kept in the audit log)
          <input name="rescueReason" required minLength={3} maxLength={200} className={inputClass} />
          <FieldError state={state} name="rescueReason" />
        </label>
      )}
      <div className={span}>
        <FormMessage state={state} />
      </div>
      <div className={`flex justify-end ${span}`}>
        <button type="submit" disabled={pending} className={primaryButtonClass}>
          {pending ? "Saving…" : submission ? "Submitted" : `Move to ${toLabel}`}
        </button>
      </div>
    </form>
  );
}

export function JobTeamForm({ action, team }: { action: Action; team: TeamChoice }) {
  const [state, onSubmit, pending] = useFormAction(action);

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <TeamFields team={team} />
      <button type="submit" disabled={pending} className={`${primaryButtonClass} self-start`}>
        {pending ? "Saving…" : "Save staff"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}

export function TimesheetLockButton({ action, label }: { action: Action; label: string }) {
  const [state, onSubmit, pending] = useFormAction(action);

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2">
      <button
        type="submit"
        disabled={pending}
        className="self-start rounded-md bg-cobalt px-5 py-2 text-sm font-semibold text-white hover:bg-navy disabled:opacity-50"
      >
        {pending ? "Saving…" : label}
      </button>
      <FormMessage state={state} />
    </form>
  );
}

// Admin records the invoice number when marking a bill raised. A bill that is all no charge needs none.
export function MarkBilledForm({ action, needsInvoice }: { action: Action; needsInvoice: boolean }) {
  const [state, onSubmit, pending] = useFormAction(action);

  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-2">
      {needsInvoice && (
        <label className={labelClass}>
          Invoice no.
          <input name="invoiceNo" required maxLength={40} className={`${inputClass} !w-44`} />
          <FieldError state={state} name="invoiceNo" />
        </label>
      )}
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "Saving…" : needsInvoice ? "Mark billed" : "Record no charge"}
      </button>
      <div className="w-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function PreAuditDeadlineForm({ action, current }: { action: Action; current: string | null }) {
  const [state, onSubmit, pending] = useFormAction(action);

  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      <label className={labelClass}>
        Pre-audit deadline
        <input name="preAuditDeadline" type="date" defaultValue={current ?? ""} required className={`${inputClass} !w-44`} />
      </label>
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-cobalt px-5 py-2 text-sm font-semibold text-white hover:bg-navy disabled:opacity-50"
      >
        {current ? "Update deadline" : "Set deadline"}
      </button>
      <div className="w-full">
        <FieldError state={state} name="preAuditDeadline" />
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function JobBudgetForm({
  action,
  budgetHours,
  budgetCost,
}: {
  action: Action;
  budgetHours: string;
  budgetCost: string;
}) {
  const [state, onSubmit, pending] = useFormAction(action);

  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      <label className={labelClass}>
        Budget hours
        <input
          name="budgetHours"
          type="number"
          step="0.25"
          min="0"
          defaultValue={budgetHours}
          className={`${inputClass} !w-32`}
        />
      </label>
      <label className={labelClass}>
        Budget cost (RM)
        <input
          name="budgetCost"
          type="number"
          step="0.01"
          min="0"
          defaultValue={budgetCost}
          className={`${inputClass} !w-40`}
        />
      </label>
      <button type="submit" disabled={pending} className="rounded-md bg-cobalt px-5 py-2 text-sm font-semibold text-white hover:bg-navy disabled:opacity-50">
        Save budget
      </button>
      <div className="w-full">
        <FieldError state={state} name="budgetHours" />
        <FieldError state={state} name="budgetCost" />
        <FormMessage state={state} />
      </div>
    </form>
  );
}

// Finishing a printing or billing step: pick the date it was done and press one button. No hours
// and no long note.
export function AdminStepButton({
  action,
  label,
  dateLabel,
  today,
  rescue,
  askInvoice,
}: {
  action: Action;
  label: string;
  dateLabel: string;
  today: string;
  // A Master Admin stepping in for the person who normally does this step must say why.
  rescue?: boolean;
  // A bill is waiting for this job, so the invoice number is recorded here too.
  askInvoice?: boolean;
}) {
  const [state, onSubmit, pending] = useFormAction(action);

  return (
    <form onSubmit={onSubmit} className="flex max-w-sm flex-col gap-3">
      <label className={labelClass}>
        {dateLabel}
        <input name="date" type="date" required defaultValue={today} max={today} className={`${inputClass} !w-48`} />
        <FieldError state={state} name="date" />
      </label>
      {rescue && (
        <>
          <p className="rounded-md border border-line bg-alabaster px-3 py-2 text-sm text-navy">
            You are doing this for the person who normally does it. The reason is kept in the job history and the audit log.
          </p>
          <label className={labelClass}>
            Reason
            <input name="reason" required minLength={3} maxLength={200} className={inputClass} />
            <FieldError state={state} name="reason" />
          </label>
          {askInvoice && (
            <label className={labelClass}>
              Invoice number (leave blank only if the bill is no charge)
              <input name="invoiceNo" maxLength={40} className={`${inputClass} !w-48`} />
              <FieldError state={state} name="invoiceNo" />
            </label>
          )}
        </>
      )}
      <button type="submit" disabled={pending} className={`${primaryButtonClass} self-start`}>
        {pending ? "Saving…" : label}
      </button>
      <FormMessage state={state} />
    </form>
  );
}

// Says nothing goes out, for example because the client collects the documents. It closes the reminder.
export function NoDespatchForm({ action }: { action: Action }) {
  const [state, onSubmit, pending] = useFormAction(action);

  return (
    <form onSubmit={onSubmit} className="flex max-w-sm flex-col gap-3">
      <label className={labelClass}>
        Nothing to despatch: why?
        <input name="note" maxLength={200} defaultValue="Client collects the documents" className={inputClass} />
        <FieldError state={state} name="note" />
      </label>
      <button type="submit" disabled={pending} className="self-start rounded-md border border-line bg-white px-5 py-2 text-sm font-semibold text-navy hover:border-cobalt disabled:opacity-50">
        {pending ? "Saving…" : "Nothing to despatch"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}

// The team records when everything was sent back to the client, or says there is nothing to despatch. Nothing waits for it.
export function DespatchForm({ action, today }: { action: Action; today: string }) {
  const [state, onSubmit, pending] = useFormAction(action);

  return (
    <form onSubmit={onSubmit} className="flex max-w-sm flex-col gap-3">
      <label className={labelClass}>
        How
        <select name="method" defaultValue="BY_COMPANY" className={inputClass}>
          <option value="BY_COMPANY">Despatched by the company</option>
          <option value="CLIENT_COLLECTED">Collected by the client</option>
        </select>
        <FieldError state={state} name="method" />
      </label>
      <label className={labelClass}>
        Date everything went back to the client
        <input name="date" type="date" required defaultValue={today} max={today} className={`${inputClass} !w-48`} />
        <FieldError state={state} name="date" />
      </label>
      <button type="submit" disabled={pending} className={`${primaryButtonClass} self-start`}>
        {pending ? "Saving…" : "Mark as despatched"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}

export function MitrsForm({ action, today }: { action: Action; today: string }) {
  const [state, onSubmit, pending] = useFormAction(action);

  return (
    <form onSubmit={onSubmit} className="grid max-w-4xl grid-cols-1 gap-4 md:grid-cols-2">
      <label className={labelClass}>
        Date of submission to MITRS
        <input name="date" type="date" required defaultValue={today} max={today} className={`${inputClass} !w-48`} />
        <FieldError state={state} name="date" />
      </label>
      <label className={labelClass}>
        Hours (optional, goes to your timesheet)
        <input name="hours" type="number" inputMode="decimal" step="0.25" min="0" className={`${inputClass} !w-32`} />
        <FieldError state={state} name="hours" />
      </label>
      <label className={`${labelClass} md:col-span-2`}>
        Note (optional)
        <input name="note" className={inputClass} />
      </label>
      <div className="md:col-span-2">
        <FormMessage state={state} />
        <button type="submit" disabled={pending} className={primaryButtonClass}>
          {pending ? "Saving…" : "MITRS submitted"}
        </button>
      </div>
    </form>
  );
}

export function SubmittedDateForm({ action, current, today }: { action: Action; current: string; today: string }) {
  const [state, onSubmit, pending] = useFormAction(action);

  return (
    <details open={!current} className="text-sm text-navy">
      <summary className="cursor-pointer font-medium text-cobalt underline">{current ? "Correct the date" : "Enter the date submitted"}</summary>
      <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3 pt-2">
        <label className={labelClass}>
          Date submitted
          <input name="date" type="date" required defaultValue={current} max={today} className={`${inputClass} !w-48`} />
        </label>
        <button type="submit" disabled={pending} className={primaryButtonClass}>
          {pending ? "Saving…" : "Save date"}
        </button>
        <div className="w-full">
          <FieldError state={state} name="date" />
          <FormMessage state={state} />
        </div>
      </form>
    </details>
  );
}

export function TaxPaidForm({ action, current, today }: { action: Action; current: string; today: string }) {
  const [state, onSubmit, pending] = useFormAction(action);

  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      <label className={labelClass}>
        Tax paid on
        <input name="date" type="date" defaultValue={current} max={today} className={`${inputClass} !w-48`} />
      </label>
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "Saving…" : "Save"}
      </button>
      <div className="w-full">
        <FieldError state={state} name="date" />
        <FormMessage state={state} />
      </div>
    </form>
  );
}
