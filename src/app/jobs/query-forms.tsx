"use client";

import { useEffect, useRef } from "react";
import { FieldError, FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

export function QueryTextForm({ action, name, label, button, initial }: { action: Action; name: "question" | "answer"; label: string; button: string; initial?: string }) {
  const [state, onSubmit, pending] = useFormAction(action);
  const form = useRef<HTMLFormElement>(null);
  // A new question starts from an empty box.
  useEffect(() => {
    if (state?.ok && name === "question") form.current?.reset();
  }, [state, name]);

  return (
    <form ref={form} onSubmit={onSubmit} className="flex max-w-xl flex-col gap-2">
      <label className={labelClass}>
        {label}
        <textarea name={name} required rows={2} maxLength={2000} defaultValue={initial} className={inputClass} />
        <FieldError state={state} name={name} />
      </label>
      <button type="submit" disabled={pending} className={`${primaryButtonClass} self-start`}>
        {pending ? "Saving…" : button}
      </button>
      <FormMessage state={state} />
    </form>
  );
}

export function CloseQueryButton({ action }: { action: Action }) {
  const [state, onSubmit, pending] = useFormAction(action);

  return (
    <form onSubmit={onSubmit} className="flex flex-col items-start gap-1">
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        {pending ? "Closing…" : "Close query"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}
