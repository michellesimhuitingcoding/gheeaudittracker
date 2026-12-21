"use client";

import { FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

// Starts the Form C draft while the audit is in final review. Opens the same Form C job the audit would open later.
export function StartEarlyFormC({ action }: { action: Action }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2">
      <p className="text-sm text-navy/80">Optional. You can start the Form C draft now on provisional information. It is the same Form C job, so nothing is duplicated when the audit is finalised. It cannot be approved or submitted until it is reconciled to the final audit.</p>
      <div>
        <button type="submit" disabled={pending} className={primaryButtonClass}>
          {pending ? "Starting…" : "Start Form C draft now"}
        </button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function ReconcileForm({ action, label }: { action: Action; label: string }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2">
      <label className={labelClass}>
        What you checked (optional): for example, taxable profit and schedules agree to the signed accounts
        <input name="note" maxLength={500} className={inputClass} />
      </label>
      <div>
        <button type="submit" disabled={pending} className={primaryButtonClass}>
          {pending ? "Saving…" : label}
        </button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function ConfirmBasisForm({ action }: { action: Action }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2">
      <details className="text-sm text-navy/80">
        <summary className="cursor-pointer font-semibold text-navy">The tax basis period or YA is different (for example two accounting periods combined)</summary>
        <p>Only fill these in if the actual tax basis period is not the accounting period. Leave them empty to confirm the dates as shown. This creates no other return and decides no tax treatment.</p>
        <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
          <label className={labelClass}>
            Basis period starts
            <input name="start" type="date" className={inputClass} />
          </label>
          <label className={labelClass}>
            Basis period ends
            <input name="end" type="date" className={inputClass} />
          </label>
          <label className={labelClass}>
            YA
            <input name="ya" type="number" min={2000} max={2100} className={inputClass} />
          </label>
        </div>
      </details>
      <label className={labelClass}>
        What you relied on (required), for example the public ruling paragraph or the LHDN letter
        <input name="note" required minLength={3} maxLength={500} className={inputClass} />
      </label>
      <div>
        <button type="submit" disabled={pending} className={primaryButtonClass}>
          {pending ? "Saving…" : "Confirm these dates"}
        </button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
