"use client";

import { useEffect, useRef } from "react";
import { FieldError, FormMessage } from "@/components/form-message";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";
import { MAX_NOTE_LENGTH } from "@/lib/notes/schema";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

export function NoteForm({ action }: { action: Action }) {
  const [state, onSubmit, pending] = useFormAction(action);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) ref.current?.reset();
  }, [state]);

  return (
    <form ref={ref} onSubmit={onSubmit} className="flex max-w-xl flex-col gap-2">
      <label className="flex flex-col gap-1.5 text-sm font-medium text-navy">
        Add a note
        <textarea
          name="body"
          rows={3}
          required
          maxLength={MAX_NOTE_LENGTH}
          className="rounded-md border border-line bg-white px-3 py-2 text-sm text-navy"
        />
        <FieldError state={state} name="body" />
      </label>
      <FormMessage state={state} />
      <button
        type="submit"
        disabled={pending}
        className="self-start rounded-md bg-cobalt px-5 py-2 text-sm font-semibold text-white hover:bg-navy disabled:opacity-50"
      >
        {pending ? "Saving…" : "Add note"}
      </button>
    </form>
  );
}
