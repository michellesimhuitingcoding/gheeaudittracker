"use client";

import type { ReactNode } from "react";
import { FieldError, FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

// A section of the form: saves as a draft at any time. The version number goes with it, so a page that is out of date is refused.
export function SectionForm({ action, version, children, saveLabel = "Save draft", editable = true, stamp }: { action: Action; version: number; children: ReactNode; saveLabel?: string; editable?: boolean; stamp?: string }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <input type="hidden" name="version" value={version} />
      {stamp !== undefined && <input type="hidden" name="stamp" value={stamp} />}
      {children}
      {editable && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={pending} className={primaryButtonClass}>
            {pending ? "Saving…" : saveLabel}
          </button>
        </div>
      )}
      <FormMessage state={state} />
    </form>
  );
}

// One button, optionally with a reason (return) or a checkbox (approve). Used for submit, send, return, delegate and approve.
export function DecisionForm({
  action,
  version,
  button,
  reasonLabel,
  checkbox,
  note,
  tone = "primary",
  children,
}: {
  action: Action;
  version: number;
  button: string;
  reasonLabel?: string;
  checkbox?: string;
  note?: boolean;
  tone?: "primary" | "secondary";
  children?: ReactNode;
}) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <input type="hidden" name="version" value={version} />
      {children}
      {reasonLabel && (
        <label className={labelClass}>
          {reasonLabel}
          <textarea name="reason" rows={2} required className={inputClass} />
          <FieldError state={state} name="reason" />
        </label>
      )}
      {checkbox && (
        <label className="flex items-start gap-2 text-sm text-navy">
          <input type="checkbox" name="checklistConfirmed" className="mt-1 h-4 w-4" />
          {checkbox}
        </label>
      )}
      {checkbox && <FieldError state={state} name="checklistConfirmed" />}
      {note && (
        <label className={labelClass}>
          Decision note (optional)
          <input name="note" maxLength={500} className={inputClass} />
        </label>
      )}
      <div>
        <button type="submit" disabled={pending} className={tone === "primary" ? primaryButtonClass : secondaryButtonClass}>
          {pending ? "Please wait…" : button}
        </button>
      </div>
      <FormMessage state={state} />
      {state && !state.ok && state.fieldErrors?.form && (
        <ul className="list-disc pl-5 text-sm text-navy">
          {state.fieldErrors.form.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </form>
  );
}
