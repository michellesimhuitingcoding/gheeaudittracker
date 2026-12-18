"use client";

import { FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";

// The Master Admin's form for a new notice.
export function NoticeForm({ action, today, last }: { action: (state: FormState, formData: FormData) => Promise<FormState>; today: string; last: string }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3 text-sm text-navy">
      <label className={labelClass}>
        Notice for everyone
        <textarea name="text" required maxLength={300} rows={2} placeholder="e.g. Office closed this Friday for the public holiday." className={inputClass} />
      </label>
      <div className="flex flex-wrap items-end gap-3">
        <label className={labelClass}>
          Show until
          <input name="endsOn" type="date" required min={today} max={last} className={`${inputClass} !w-44`} />
        </label>
        <button type="submit" disabled={pending} className={primaryButtonClass}>
          {pending ? "Posting…" : "Post notice"}
        </button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
