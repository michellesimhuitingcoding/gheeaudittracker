"use client";

import { FormMessage } from "@/components/form-message";
import { inputClass, secondaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

// Loads the backup into a spare database and reports what is in it. The live data is not touched.
export function TestRestoreButton({ action }: { action: Action }) {
  const [state, onSubmit, pending] = useFormAction(action);

  return (
    <form onSubmit={onSubmit} className="flex flex-col items-start gap-2">
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        {pending ? "Testing…" : "Test restore"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}

// Puts the backup back over the live data. The Master Admin has to type the phrase.
export function RestoreForm({ action, phrase, day }: { action: Action; phrase: string; day: string }) {
  const [state, onSubmit, pending] = useFormAction(action);

  return (
    <form onSubmit={onSubmit} className="flex max-w-md flex-col gap-2">
      <p className="text-sm text-navy">
        Restoring puts the app back to how it was on {day}. Everything entered since is removed from the app, though a copy of today&apos;s data is saved first. Run Test
        restore before this.
      </p>
      <label className="flex flex-col gap-1.5 text-sm font-medium text-navy">
        Type <span className="font-mono">{phrase}</span> to confirm
        <input name="confirm" autoComplete="off" required className={inputClass} />
      </label>
      <button type="submit" disabled={pending} className="self-start rounded-md bg-gold-ink px-4 py-2 text-sm font-semibold text-white hover:bg-navy disabled:opacity-50">
        {pending ? "Restoring…" : "Restore this backup"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}
