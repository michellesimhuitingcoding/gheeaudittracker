"use client";

import { useRef, useState } from "react";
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
  const status = useRef<HTMLInputElement>(null);
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3 border-t border-line pt-3">
      <input type="hidden" name="periodEnd" value={periodEnd} />
      {/* The plan this form was opened on, so a save made on an out-of-date screen is refused instead of overwriting someone else. */}
      <input type="hidden" name="expectedPlanId" value={expectedPlanId} />
      <input ref={status} type="hidden" name="status" defaultValue="READY" />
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
      <p className="text-xs text-navy/80">A plan changes no live team, job or access. A draft is never used. A ready plan is used when that period is opened.</p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} onClick={() => status.current && (status.current.value = "READY")} className={primaryButtonClass}>
          {pending ? "Saving…" : "Save plan"}
        </button>
        <button type="submit" disabled={pending} onClick={() => status.current && (status.current.value = "DRAFT")} className={secondaryButtonClass}>
          Save as draft
        </button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export type ReplacementView = { label: string; picName: string | null; assistantNames: string[]; problems: string[] };

// Shows what would take over BEFORE the Manager confirms, with the checks the server repeats when they do.
export function WithdrawButton({ action, effect, replacement }: { action: Action; effect: string; replacement: ReplacementView }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-col items-start gap-1 rounded-md border border-line p-2">
      <p className="text-xs text-navy/80">{effect}</p>
      <p className="text-xs text-navy">
        Takes over: <b>{replacement.label}</b> · person in charge {replacement.picName ?? "not decided"}
        {replacement.assistantNames.length > 0 && ` · assisted by ${replacement.assistantNames.join(", ")}`}
      </p>
      {replacement.problems.map((problem) => (
        <p key={problem} className="text-xs font-medium text-red-700">{problem}</p>
      ))}
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        {pending ? "Withdrawing…" : replacement.problems.length > 0 ? "Withdraw anyway" : "Withdraw plan"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}

export function SimpleAction({ action, label, pendingLabel }: { action: Action; label: string; pendingLabel: string }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-col items-start gap-1">
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        {pending ? pendingLabel : label}
      </button>
      <FormMessage state={state} />
    </form>
  );
}
