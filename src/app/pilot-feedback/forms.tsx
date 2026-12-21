"use client";

import { FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import { setPilotModeAction, updateFeedbackAction } from "./actions";

const STATUS_OPTIONS: [string, string][] = [["OPEN", "Open"], ["UNDER_REVIEW", "Under review"], ["RESOLVED", "Resolved"], ["RETESTED", "Retested"]];

export function PilotModeForm({ enabled, reviewerIds, staff }: { enabled: boolean; reviewerIds: string[]; staff: { id: string; name: string; role: string }[] }) {
  const [state, onSubmit, pending] = useFormAction(setPilotModeAction);
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <label className="flex items-center gap-2 text-sm font-medium text-navy"><input type="checkbox" name="enabled" defaultChecked={enabled} /> Pilot mode on (shows “Give Feedback” on every page)</label>
      <fieldset className="flex flex-col gap-1 text-sm">
        <legend className="font-medium text-navy">Read-only reviewers (can read and export, cannot change anything)</legend>
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
          {staff.map((s) => <label key={s.id} className="flex items-center gap-2"><input type="checkbox" name="reviewerIds" value={s.id} defaultChecked={reviewerIds.includes(s.id)} /> {s.name} <span className="text-navy/70">({s.role.replace(/_/g, " ").toLowerCase()})</span></label>)}
        </div>
      </fieldset>
      <FormMessage state={state} />
      <div><button type="submit" disabled={pending} className={primaryButtonClass}>Save pilot settings</button></div>
    </form>
  );
}

export function UpdateForm({ id, status, resolutionNote, fixReference }: { id: string; status: string; resolutionNote: string | null; fixReference: string | null }) {
  const [state, onSubmit, pending] = useFormAction(updateFeedbackAction);
  return (
    <form onSubmit={onSubmit} className="grid grid-cols-1 gap-2 md:grid-cols-4">
      <input type="hidden" name="id" value={id} />
      <label className={labelClass}>Status
        <select name="status" defaultValue={status} className={inputClass}>{STATUS_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      </label>
      <label className={`${labelClass} md:col-span-2`}>Resolution note
        <input name="resolutionNote" defaultValue={resolutionNote ?? ""} maxLength={1000} className={inputClass} />
      </label>
      <label className={labelClass}>Fix commit or reference
        <input name="fixReference" defaultValue={fixReference ?? ""} maxLength={120} className={inputClass} />
      </label>
      <div className="flex items-center gap-3 md:col-span-4">
        <button type="submit" disabled={pending} className={primaryButtonClass}>Save</button>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
