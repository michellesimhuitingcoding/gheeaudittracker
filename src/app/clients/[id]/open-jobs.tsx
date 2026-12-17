"use client";

import { useId, useState } from "react";
import { FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";
import { TeamFields, type TeamChoice } from "../../jobs/team-fields";

type Option = { value: string; label: string };
type Tax = { ticks: Option[]; groups: { label: string; options: Option[] }[]; ideas: readonly string[] };

const rowClass = "flex flex-wrap items-end gap-5";
const headClass = "w-14 py-2 font-semibold";

// The Manager ticks the year's jobs, chooses who handles the company, and opens them in one go.
export function OpenJobsForm({
  action,
  year,
  audit,
  tax,
  team,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  year: number;
  // Each left out when the viewer cannot open that kind of job here.
  audit?: { ticked: boolean };
  tax?: Tax;
  team?: TeamChoice;
}) {
  const [state, onSubmit, pending] = useFormAction(action);
  const [other, setOther] = useState("");
  const listId = useId();

  return (
    <form onSubmit={onSubmit} className="flex flex-col items-start gap-4 text-sm text-navy">
      <label className={labelClass}>
        Year
        <input name="year" type="number" min="2000" max="2100" required defaultValue={year} className={`${inputClass} !w-28`} />
      </label>
      {audit && (
        <div className={rowClass}>
          <span className={headClass}>Audit</span>
          <label className="flex items-center gap-2 py-2">
            <input type="checkbox" name="audit" defaultChecked={audit.ticked} />
            Audit job
          </label>
        </div>
      )}
      {tax && (
        <div className={rowClass}>
          <span className={headClass}>Tax</span>
          {tax.ticks.map((form) => (
            <label key={form.value} className="flex items-center gap-2 py-2">
              <input type="checkbox" name="forms" value={form.value} />
              {form.label}
            </label>
          ))}
          <label className={labelClass}>
            Other tax form
            <select name="other" value={other} onChange={(event) => setOther(event.target.value)} className={inputClass}>
              <option value="">None</option>
              {tax.groups.map((group) => (
                <optgroup key={group.label} label={group.label}>
                  {group.options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          {other === "OTHER" && (
            <label className={labelClass}>
              Service name
              <input name="title" list={listId} placeholder="e.g. RPGT: disposal of property" className={inputClass} />
              <datalist id={listId}>
                {tax.ideas.map((idea) => (
                  <option key={idea} value={idea} />
                ))}
              </datalist>
            </label>
          )}
          {(other === "FORM_Q" || other === "FORM_N") && (
            <label className={labelClass}>
              Date on the assessment notice
              <input name="noticeDate" type="date" required={other === "FORM_Q"} className={inputClass} />
            </label>
          )}
        </div>
      )}
      {team && <TeamFields team={team} open />}
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "Opening…" : "Open jobs"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}
