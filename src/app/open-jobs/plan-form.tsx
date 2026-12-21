"use client";

import { useState } from "react";
import { FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { PersonOption } from "@/lib/clients/queries";
import type { FormState } from "@/lib/form-state";
import { StaffPicker } from "../clients/staff-picker";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

// The Manager plans the team for the next period. Nothing live changes when it is saved.
export function PlanForm({ action, periodEnd, expectedPlanId, seniorId, assignedStaffIds, note, seniors, assignable }: { action: Action; periodEnd: string; expectedPlanId: string; seniorId: string; assignedStaffIds: string[]; note: string; seniors: PersonOption[]; assignable: PersonOption[] }) {
  const [state, onSubmit, pending] = useFormAction(action);
  const [pic, setPic] = useState(seniorId);
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3 border-t border-line pt-3">
      <input type="hidden" name="periodEnd" value={periodEnd} />
      {/* The plan this form was opened on, so a save made on an out-of-date screen is refused instead of overwriting someone else. */}
      <input type="hidden" name="expectedPlanId" value={expectedPlanId} />
      <label className={labelClass}>
        Person in charge
        <select name="seniorId" value={pic} onChange={(event) => setPic(event.target.value)} className={inputClass + " !w-72"}>
          <option value="">Not decided</option>
          {seniors.map((person) => (
            <option key={person.id} value={person.id}>
              {person.name}
              {person.away ? ` (away ${person.awayPeriod ?? ""})` : ""}
            </option>
          ))}
        </select>
      </label>
      <div className={labelClass}>
        Assisting staff
        <StaffPicker name="assignedStaffIds" people={assignable} selected={assignedStaffIds} exclude={pic} />
      </div>
      <label className={labelClass}>
        Note (optional)
        <input name="note" defaultValue={note} maxLength={500} className={inputClass} />
      </label>
      <p className="text-xs text-navy/80">A plan changes no live team, job or access. It is used when that period&rsquo;s team is recorded.</p>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={primaryButtonClass}>
          {pending ? "Saving…" : "Save plan"}
        </button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function WithdrawButton({ action, effect }: { action: Action; effect: string }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-col items-start gap-1">
      <p className="text-xs text-navy/80">{effect}</p>
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        {pending ? "Withdrawing…" : "Withdraw plan"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}
