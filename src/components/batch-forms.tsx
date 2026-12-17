"use client";

import { FieldError, FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

export function CountsNeededForm({ action, options }: { action: Action; options: { kind: string; label: string; needed: boolean }[] }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-center gap-4">
      {options.map((option) => (
        <label key={option.kind} className="flex items-center gap-2 text-sm text-navy">
          <input type="checkbox" name="counts" value={option.kind} defaultChecked={option.needed} />
          {option.label}
        </label>
      ))}
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        Save counts
      </button>
      <div className="w-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function CountDoneForm({ action, current, today }: { action: Action; current: string | null; today: string }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-2">
      <label className={labelClass}>
        Date counted
        <input name="countedOn" type="date" required max={today} defaultValue={current ?? today} className={inputClass} />
      </label>
      <button type="submit" disabled={pending} className={current ? secondaryButtonClass : primaryButtonClass}>
        {current ? "Change date" : "Done"}
      </button>
      <div className="w-full">
        <FieldError state={state} name="countedOn" />
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function ExtensionRequestForm({ action }: { action: Action }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      <label className={labelClass}>
        New date wanted
        <input name="preAuditDeadline" type="date" required className={inputClass} />
        <FieldError state={state} name="preAuditDeadline" />
      </label>
      <label className={`${labelClass} min-w-64 flex-1`}>
        Reason
        <input name="reason" required maxLength={300} className={inputClass} />
        <FieldError state={state} name="reason" />
      </label>
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        Ask for extension
      </button>
      <div className="w-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function ExtensionDecisionForm({ action }: { action: Action }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      <button type="submit" name="decision" value="approve" disabled={pending} className={primaryButtonClass}>
        Approve
      </button>
      <label className={`${labelClass} min-w-56 flex-1`}>
        Reason, if refusing
        <input name="note" maxLength={300} className={inputClass} />
        <FieldError state={state} name="note" />
      </label>
      <button type="submit" name="decision" value="refuse" disabled={pending} className={secondaryButtonClass}>
        Refuse
      </button>
      <div className="w-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function SsmExtensionForm({ action, filings }: { action: Action; filings: { value: string; label: string }[] }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      <label className={labelClass}>
        Filing
        <select name="filing" required defaultValue="" className={inputClass}>
          <option value="" disabled>
            Choose a filing
          </option>
          {filings.map((filing) => (
            <option key={filing.value} value={filing.value}>
              {filing.label}
            </option>
          ))}
        </select>
        <FieldError state={state} name="filing" />
      </label>
      <label className={labelClass}>
        Extended to
        <input name="newDue" type="date" required className={inputClass} />
        <FieldError state={state} name="newDue" />
      </label>
      <label className={`${labelClass} min-w-48 flex-1`}>
        Reason
        <input name="reason" required maxLength={300} className={inputClass} />
        <FieldError state={state} name="reason" />
      </label>
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        Record extension
      </button>
      <div className="w-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function RemoveExtensionButton({ action }: { action: Action }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit}>
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        Remove
      </button>
      <FormMessage state={state} />
    </form>
  );
}
