"use client";

import { useEffect, useRef } from "react";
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
  submission,
}: {
  action: Action;
  fromStage: string;
  toLabel: string;
  needsReviewNote: boolean;
  // Given when this move is the submission of a tax form: its date is recorded.
  submission?: { today: string; mitrs: boolean };
}) {
  const [state, onSubmit, pending] = useFormAction(action);
  const ref = useResetOnSuccess(state);
  const span = "md:col-span-2";

  return (
    <form
      ref={ref}
      onSubmit={onSubmit}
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
          {submission.mitrs ? (
            <label className={labelClass}>
              MITRS date (only if submitted too)
              <input name="mitrsOn" type="date" max={submission.today} className={`${inputClass} !w-48`} />
              <FieldError state={state} name="mitrsOn" />
            </label>
          ) : (
            <span />
          )}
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
        <label className={`${labelClass} ${span}`}>
          Review note (required)
          <textarea name="reviewNote" rows={3} required className={inputClass} />
          <FieldError state={state} name="reviewNote" />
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

export function CreateJobForm({ action, defaultYear, team }: { action: Action; defaultYear: number; team?: TeamChoice }) {
  const [state, onSubmit, pending] = useFormAction(action);

  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      <label className={labelClass}>
        Financial year
        <input name="year" type="number" defaultValue={defaultYear} required className={`${inputClass} !w-32`} />
      </label>
      {team && <TeamFields team={team} />}
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-cobalt px-5 py-2 text-sm font-semibold text-white hover:bg-navy disabled:opacity-50"
      >
        Open Audit Job
      </button>
      <div className="w-full">
        <FieldError state={state} name="year" />
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function CheckInButton({ action, checkedIn }: { action: Action; checkedIn: boolean }) {
  const [state, onSubmit, pending] = useFormAction(action);

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2">
      <button
        type="submit"
        disabled={pending || checkedIn}
        className="self-start rounded-md bg-cobalt px-5 py-2 text-sm font-semibold text-white hover:bg-navy disabled:opacity-50"
      >
        {checkedIn ? "Checked in today" : pending ? "Saving…" : "I'm working on this today"}
      </button>
      <FormMessage state={state} />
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

export function BillFigureForm({ action, current }: { action: Action; current: string }) {
  const [state, onSubmit, pending] = useFormAction(action);

  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      <label className={labelClass}>
        Final amount to bill (RM)
        <input name="amount" type="number" inputMode="decimal" step="0.01" min="0.01" required defaultValue={current} className={`${inputClass} !w-48`} />
      </label>
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "Saving…" : "Send to Admin to bill"}
      </button>
      <div className="w-full">
        <FieldError state={state} name="amount" />
        <FormMessage state={state} />
      </div>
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
}: {
  action: Action;
  label: string;
  dateLabel: string;
  today: string;
}) {
  const [state, onSubmit, pending] = useFormAction(action);

  return (
    <form onSubmit={onSubmit} className="flex max-w-sm flex-col gap-3">
      <label className={labelClass}>
        {dateLabel}
        <input name="date" type="date" required defaultValue={today} max={today} className={`${inputClass} !w-48`} />
        <FieldError state={state} name="date" />
      </label>
      <button type="submit" disabled={pending} className={`${primaryButtonClass} self-start`}>
        {pending ? "Saving…" : label}
      </button>
      <FormMessage state={state} />
    </form>
  );
}

// The person in charge may note when the signed report went out. Nothing waits for it.
export function DespatchForm({ action, today }: { action: Action; today: string }) {
  const [state, onSubmit, pending] = useFormAction(action);

  return (
    <form onSubmit={onSubmit} className="flex max-w-sm flex-col gap-3">
      <label className={labelClass}>
        Date despatched (optional)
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
    <details className="text-sm text-navy">
      <summary className="cursor-pointer underline">{current ? "Correct the date" : "Enter the date submitted"}</summary>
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
