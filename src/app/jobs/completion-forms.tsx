"use client";

import { FieldError, FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

export function DatedForm({ action, label, button, today }: { action: Action; label: string; button: string; today: string }) {
  const [state, onSubmit, pending] = useFormAction(action);

  return (
    <form onSubmit={onSubmit} className="flex max-w-sm flex-col gap-3">
      <label className={labelClass}>
        {label}
        <input name="date" type="date" required defaultValue={today} max={today} className={`${inputClass} !w-48`} />
        <FieldError state={state} name="date" />
      </label>
      <button type="submit" disabled={pending} className={`${primaryButtonClass} self-start`}>
        {pending ? "Saving…" : button}
      </button>
      <FormMessage state={state} />
    </form>
  );
}

export function ArchiveButton({ action }: { action: Action }) {
  const [state, onSubmit, pending] = useFormAction(action);

  return (
    <form onSubmit={onSubmit} className="flex flex-col items-start gap-2">
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "Archiving…" : "Archive this audit"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}
