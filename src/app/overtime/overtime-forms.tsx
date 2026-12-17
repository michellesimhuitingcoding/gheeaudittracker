"use client";

import { FieldError, FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

// One click sends the month: the Manager is already chosen from the clients worked on.
export function SubmitClaimForm({
  action,
  period,
  managers,
  defaultManagerId,
  label,
}: {
  action: Action;
  period: string;
  managers: { id: string; name: string }[];
  defaultManagerId: string;
  label: string;
}) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="period" value={period} />
      <label className={labelClass}>
        Manager
        <select name="managerId" defaultValue={defaultManagerId} required className={inputClass}>
          <option value="" disabled>
            Choose a Manager
          </option>
          {managers.map((person) => (
            <option key={person.id} value={person.id}>
              {person.name}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {label}
      </button>
      <div className="w-full">
        <FieldError state={state} name="managerId" />
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function DecideClaimForm({ action }: { action: Action }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      <button type="submit" name="decision" value="approve" disabled={pending} className={primaryButtonClass}>
        Approve
      </button>
      <label className={`${labelClass} min-w-56 flex-1`}>
        Reason, if returning
        <input name="reason" maxLength={500} className={inputClass} />
      </label>
      <button type="submit" name="decision" value="return" disabled={pending} className={secondaryButtonClass}>
        Return to staff
      </button>
      <div className="w-full">
        <FieldError state={state} name="reason" />
        <FormMessage state={state} />
      </div>
    </form>
  );
}
