"use client";

import { FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";
import { TeamFields, type TeamChoice } from "../../jobs/team-fields";

// The Manager ticks the jobs for a year, chooses who handles the company, and opens them in one go.
export function OpenJobsForm({
  action,
  year,
  audit,
  forms,
  team,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  year: number;
  // Left out when the viewer cannot open an audit job here.
  audit?: { ticked: boolean };
  forms: { value: string; label: string }[];
  team?: TeamChoice;
}) {
  const [state, onSubmit, pending] = useFormAction(action);

  return (
    <form onSubmit={onSubmit} className="flex flex-col items-start gap-3">
      <div className="flex flex-wrap items-end gap-5 text-sm text-navy">
        <label className={labelClass}>
          Year
          <input name="year" type="number" min="2000" max="2100" required defaultValue={year} className={`${inputClass} !w-28`} />
        </label>
        {audit && (
          <label className="flex items-center gap-2 py-2">
            <input type="checkbox" name="audit" defaultChecked={audit.ticked} />
            Audit job
          </label>
        )}
        {forms.map((form) => (
          <label key={form.value} className="flex items-center gap-2 py-2">
            <input type="checkbox" name="forms" value={form.value} />
            {form.label}
          </label>
        ))}
      </div>
      {team && <TeamFields team={team} />}
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "Opening…" : "Open jobs"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}
