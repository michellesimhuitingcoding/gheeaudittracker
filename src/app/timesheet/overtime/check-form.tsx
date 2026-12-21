"use client";

import { FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

export function OtCheckForm({ action, fingerprint, total }: { action: Action; fingerprint: string; total: number }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <input type="hidden" name="fingerprint" value={fingerprint} />
      <label className={labelClass}>
        Hours the person claimed by hand
        <input name="claimedHours" type="number" step="0.25" min="0" max="744" required defaultValue={total} className={inputClass + " !w-32"} />
      </label>
      <label className={labelClass}>
        Claim reference (optional)
        <input name="claimRef" maxLength={80} className={inputClass + " !w-64"} />
      </label>
      <label className={labelClass}>
        Note (optional)
        <input name="note" maxLength={500} className={inputClass} />
      </label>
      <p className="text-xs text-navy/80">This only compares hours. It does not approve or pay anything, and it never changes a timesheet entry.</p>
      <div>
        <button type="submit" disabled={pending} className={primaryButtonClass}>{pending ? "Saving…" : "Record this check"}</button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
