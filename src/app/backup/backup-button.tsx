"use client";

import { FormMessage } from "@/components/form-message";
import { primaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";

export function BackupButton({ action }: { action: (prev: FormState, formData: FormData) => Promise<FormState> }) {
  const [state, onSubmit, pending] = useFormAction(action);

  return (
    <form onSubmit={onSubmit} className="flex flex-col items-start gap-2">
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "Backing up…" : "Back up now"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}
