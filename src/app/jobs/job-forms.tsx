"use client";

import { useEffect, useRef } from "react";
import { FieldError, FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";
import { addHandoverPhrase } from "@/lib/jobs/drawer";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;


function useResetOnSuccess(state: FormState) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) ref.current?.reset();
  }, [state]);
  return ref;
}

// `chips` adds one-click handover phrases; `compact` is for the narrow drawer.
export function StageMoveForm({
  action,
  fromStage,
  toLabel,
  needsReviewNote,
  chips,
  defaultNextAction,
  compact,
}: {
  action: Action;
  fromStage: string;
  toLabel: string;
  needsReviewNote: boolean;
  chips?: readonly string[];
  defaultNextAction?: string;
  compact?: boolean;
}) {
  const [state, onSubmit, pending] = useFormAction(action);
  const ref = useResetOnSuccess(state);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const span = compact ? "" : "md:col-span-2";

  return (
    <form
      ref={ref}
      onSubmit={onSubmit}
      className={`grid grid-cols-1 gap-4 ${compact ? "" : "max-w-4xl md:grid-cols-2"}`}
    >
      <input type="hidden" name="fromStage" value={fromStage} />
      <div className={`flex flex-col gap-2 ${span}`}>
        <label className={labelClass}>
          Progress note (optional)
          <textarea
            name="progressNote"
            rows={2}
            ref={noteRef}
            className={inputClass}
          />
          <FieldError state={state} name="progressNote" />
        </label>
        {chips && (
          <div className="flex flex-wrap gap-1.5" aria-label="Handover notes">
            {chips.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => {
                  const field = noteRef.current;
                  if (field) field.value = addHandoverPhrase(field.value, chip);
                }}
                className="rounded-full border border-line bg-white px-2.5 py-1 text-xs font-medium text-navy hover:border-cobalt"
              >
                {chip}
              </button>
            ))}
          </div>
        )}
      </div>
      <label className={labelClass}>
        Hours (optional)
        <input name="hours" type="number" inputMode="decimal" step="0.25" min="0" className={`${inputClass} !w-32`} />
        <FieldError state={state} name="hours" />
      </label>
      <label className={labelClass}>
        Next action (optional)
        <input name="nextAction" defaultValue={defaultNextAction} key={defaultNextAction} className={inputClass} />
        <FieldError state={state} name="nextAction" />
      </label>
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
          {pending ? "Saving…" : compact ? `Advance to ${toLabel} →` : `Move to ${toLabel}`}
        </button>
      </div>
    </form>
  );
}

export function CreateJobForm({ action, defaultYear }: { action: Action; defaultYear: number }) {
  const [state, onSubmit, pending] = useFormAction(action);

  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      <label className={labelClass}>
        Financial year
        <input name="year" type="number" defaultValue={defaultYear} required className={`${inputClass} !w-32`} />
      </label>
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-cobalt px-5 py-2 text-sm font-semibold text-white hover:bg-navy disabled:opacity-50"
      >
        Create audit job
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
        {current ? "Update deadline" : "Confirm deadline"}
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

// The person in charge confirms the signed report went out, and when.
export function DespatchForm({ action, today }: { action: Action; today: string }) {
  const [state, onSubmit, pending] = useFormAction(action);

  return (
    <form onSubmit={onSubmit} className="flex max-w-sm flex-col gap-3">
      <label className={labelClass}>
        Date despatched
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
