"use client";

import { useId, useState, type ChangeEvent } from "react";
import { FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";
import { TeamFields, type TeamChoice } from "../jobs/team-fields";

type Option = { value: string; label: string };
type Tax = { ticks: (Option & { ticked?: boolean })[]; groups: { label: string; options: Option[] }[]; ideas: readonly string[] };
type Count = Option & { needed: boolean };

const rowClass = "flex flex-wrap items-end gap-5";
const headClass = "w-14 py-2 font-semibold";

// The Manager ticks the year's jobs, chooses who handles the company, and opens them in one go.
export function OpenJobsForm({
  action,
  year,
  audit,
  tax,
  counts,
  team,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  year: number;
  // Each left out when the viewer cannot open that kind of job here.
  audit?: { ticked: boolean };
  tax?: Tax;
  counts?: Count[];
  team?: TeamChoice;
}) {
  const [state, onSubmit, pending] = useFormAction(action);
  // The forms ticked from the full list, to ask for what some of them need.
  const [extra, setExtra] = useState<ReadonlySet<string>>(new Set());
  const toggle = (event: ChangeEvent<HTMLInputElement>) => {
    const next = new Set(extra);
    if (event.target.checked) next.add(event.target.value);
    else next.delete(event.target.value);
    setExtra(next);
  };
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
              <input type="checkbox" name="forms" value={form.value} defaultChecked={form.ticked} />
              {form.label}
            </label>
          ))}
          <details className="w-full">
            <summary className="cursor-pointer font-medium text-cobalt">More tax forms</summary>
            <div className="mt-2 flex flex-col gap-3 rounded-md border border-line p-3">
              {tax.groups.map((group) => (
                <fieldset key={group.label} className="flex flex-wrap gap-x-5 gap-y-2">
                  <legend className="mb-1 text-xs text-navy/80">{group.label}</legend>
                  {group.options.map((option) => (
                    <label key={option.value} className="flex items-center gap-2">
                      <input type="checkbox" name="forms" value={option.value} onChange={toggle} />
                      {option.label}
                    </label>
                  ))}
                </fieldset>
              ))}
              {extra.has("OTHER") && (
                <label className={labelClass}>
                  Name of the other service
                  <input name="title" list={listId} placeholder="e.g. RPGT: disposal of property" className={inputClass} />
                  <datalist id={listId}>
                    {tax.ideas.map((idea) => (
                      <option key={idea} value={idea} />
                    ))}
                  </datalist>
                </label>
              )}
              {(extra.has("FORM_Q") || extra.has("FORM_N")) && (
                <label className={labelClass}>
                  Date on the assessment notice
                  <input name="noticeDate" type="date" required={extra.has("FORM_Q")} className={inputClass} />
                </label>
              )}
            </div>
          </details>
        </div>
      )}
      {counts && (
        <div className={rowClass}>
          <span className={headClass}>Counts</span>
          <input type="hidden" name="askCounts" value="1" />
          {counts.map((count) => (
            <label key={count.value} className="flex items-center gap-2 py-2">
              <input type="checkbox" name="counts" value={count.value} defaultChecked={count.needed} />
              {count.label}
            </label>
          ))}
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
