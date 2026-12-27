"use client";

import { FieldError, FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;
type Values = { lodgedOn: string; ssmReference: string; evidence: string };

export function LodgementForm({ action, today, periods, record }: { action: Action; today: string; periods: { id: string; label: string }[]; record?: Values }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex max-w-md flex-col gap-3">
      {record ? (
        <input type="hidden" name="periodId" value={periods[0].id} />
      ) : (
        <label className={labelClass}>
          Financial period ended
          <select name="periodId" className={inputClass}>
            {periods.map((period) => (
              <option key={period.id} value={period.id}>
                {period.label}
              </option>
            ))}
          </select>
          <FieldError state={state} name="periodId" />
        </label>
      )}
      <label className={labelClass}>
        Date lodged with SSM
        <input type="date" name="lodgedOn" max={today} defaultValue={record?.lodgedOn} className={inputClass} />
        <FieldError state={state} name="lodgedOn" />
      </label>
      <label className={labelClass}>
        SSM acknowledgement reference
        <input name="ssmReference" defaultValue={record?.ssmReference} className={inputClass} />
        <FieldError state={state} name="ssmReference" />
      </label>
      <label className={labelClass}>
        Supporting evidence (file name or where it is kept)
        <input name="evidence" defaultValue={record?.evidence} className={inputClass} />
        <FieldError state={state} name="evidence" />
      </label>
      {record && (
        <label className={labelClass}>
          Reason for the change
          <input name="reason" className={inputClass} />
          <FieldError state={state} name="reason" />
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" name="mode" value={record ? "correct" : "record"} disabled={pending} className={primaryButtonClass}>
          {record ? "Save correction" : "Record lodgement"}
        </button>
        {record && (
          <button type="submit" name="mode" value="withdraw" disabled={pending} className={secondaryButtonClass}>
            Withdraw (entered in error)
          </button>
        )}
      </div>
      <FormMessage state={state} />
    </form>
  );
}
