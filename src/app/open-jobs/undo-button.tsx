"use client";

import { FormMessage } from "@/components/form-message";
import { secondaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

// Takes back a job opened today. A refusal (work has been done on it) is shown, not hidden.
export function UndoButton({ action }: { action: Action }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-col items-end gap-1">
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        {pending ? "Undoing…" : "Undo"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}
