"use client";

import { useEffect, useRef } from "react";
import { FieldError, FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";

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
}: {
  action: Action;
  fromStage: string;
  toLabel: string;
  needsReviewNote: boolean;
}) {
  const [state, onSubmit, pending] = useFormAction(action);
  const ref = useResetOnSuccess(state);

  return (
    <form ref={ref} onSubmit={onSubmit} className="grid max-w-4xl grid-cols-1 gap-4 md:grid-cols-2">
      <input type="hidden" name="fromStage" value={fromStage} />
      <label className={`${labelClass} md:col-span-2`}>
        Progress note
        <textarea name="progressNote" rows={3} required className={inputClass} />
        <FieldError state={state} name="progressNote" />
      </label>
      <label className={labelClass}>
        Hours
        <input name="hours" type="number" step="0.25" min="0.25" required className={inputClass} />
        <FieldError state={state} name="hours" />
      </label>
      <label className={labelClass}>
        Next action
        <input name="nextAction" required className={inputClass} />
        <FieldError state={state} name="nextAction" />
      </label>
      {needsReviewNote && (
        <label className={`${labelClass} md:col-span-2`}>
          Review note (required)
          <textarea name="reviewNote" rows={3} required className={inputClass} />
          <FieldError state={state} name="reviewNote" />
        </label>
      )}
      <div className="md:col-span-2">
        <FormMessage state={state} />
      </div>
      <div className="flex justify-end md:col-span-2">
        <button type="submit" disabled={pending} className={primaryButtonClass}>
          {pending ? "Saving…" : `Move to ${toLabel}`}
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
