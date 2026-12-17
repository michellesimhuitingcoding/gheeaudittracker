"use client";

import { startTransition, useActionState, useEffect, useRef } from "react";
import { FieldError, FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";

export function TaxExtensionForm({ action, forms }: { action: (state: FormState, formData: FormData) => Promise<FormState>; forms: { value: string; label: string }[] }) {
  const [state, onSubmit, pending] = useFormAction(action);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) ref.current?.reset();
  }, [state]);

  return (
    <form ref={ref} onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      <label className={labelClass}>
        Form
        <select name="form" required className={inputClass}>
          {forms.map((form) => (
            <option key={form.value} value={form.value}>
              {form.label}
            </option>
          ))}
        </select>
      </label>
      <label className={labelClass}>
        Usual due date
        <input name="originalDue" type="date" required className={inputClass} />
      </label>
      <label className={labelClass}>
        New due date
        <input name="newDue" type="date" required className={inputClass} />
      </label>
      <label className={labelClass}>
        Announcement
        <input name="reason" required maxLength={200} className={inputClass} />
      </label>
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        Save extension
      </button>
      <div className="w-full">
        <FieldError state={state} name="originalDue" />
        <FieldError state={state} name="newDue" />
        <FieldError state={state} name="reason" />
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function RemoveExtensionButton({ action }: { action: () => Promise<FormState> }) {
  const [state, dispatch, pending] = useActionState<FormState>(() => action(), null);
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (window.confirm("Remove this extension? The usual due date comes back.")) startTransition(() => dispatch());
        }}
        className="self-start text-sm font-medium text-navy underline hover:text-cobalt disabled:opacity-50"
      >
        Remove
      </button>
      {state && !state.ok && <FormMessage state={state} />}
    </div>
  );
}
