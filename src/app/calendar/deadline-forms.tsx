"use client";

import { startTransition, useActionState, useEffect, useRef } from "react";
import { FieldError, FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";

export function FirmDeadlineForm({ action }: { action: (state: FormState, formData: FormData) => Promise<FormState> }) {
  const [state, onSubmit, pending] = useFormAction(action);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) ref.current?.reset();
  }, [state]);

  return (
    <form ref={ref} onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      <label className={labelClass}>
        Date
        <input name="date" type="date" required className={inputClass} />
      </label>
      <label className={labelClass}>
        Deadline
        <input name="title" required maxLength={100} className={inputClass} />
      </label>
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        Add deadline
      </button>
      <div className="w-full">
        <FieldError state={state} name="date" />
        <FieldError state={state} name="title" />
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function RemoveDeadlineButton({ action, title }: { action: () => Promise<FormState>; title: string }) {
  const [state, dispatch, pending] = useActionState<FormState>(() => action(), null);
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (window.confirm(`Remove "${title}"?`)) startTransition(() => dispatch());
        }}
        className="self-start text-sm font-medium text-navy underline hover:text-cobalt disabled:opacity-50"
      >
        Remove
      </button>
      {state && !state.ok && <FormMessage state={state} />}
    </div>
  );
}
