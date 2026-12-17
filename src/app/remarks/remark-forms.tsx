"use client";

import { useEffect, useRef } from "react";
import { FieldError, FormMessage } from "@/components/form-message";
import { useFormAction } from "@/components/use-form-action";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import type { FormState } from "@/lib/form-state";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

export function AskForUpdateButton({ action }: { action: Action }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-col items-start gap-1">
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        {pending ? "Asking…" : "Ask for update"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}

export function RemarkForm({ action }: { action: Action }) {
  const [state, onSubmit, pending] = useFormAction(action);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) form.current?.reset();
  }, [state]);
  return (
    <form ref={form} onSubmit={onSubmit} className="flex w-full max-w-xl flex-col items-start gap-2">
      <textarea name="body" required maxLength={500} rows={2} aria-label="Remark" placeholder="Where the work stands now" className={`${inputClass} w-full`} />
      <FieldError state={state} name="body" />
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "Saving…" : "Save remark"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}
