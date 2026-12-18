"use client";

import { startTransition, useActionState, useEffect, useId, useRef, useState } from "react";
import { FieldError, FormMessage } from "@/components/form-message";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";
import { HOUR_PILLS, NOTE_PRESETS } from "@/lib/timesheet/week";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;
// `counts` lists the count categories an audit job's client needs.
type Option = { value: string; label: string; group?: string; counts?: string[] };
type Defaults = {
  clientId?: string;
  category: string;
  jobId: string;
  hours: string;
  note: string;
  aiAssisted: boolean;
  includeAllFirm?: boolean;
};

const inputClass = "rounded-md border border-line bg-white px-3 py-2 text-sm text-navy";
const labelClass = "flex flex-col gap-1.5 text-sm font-medium text-navy";
const chipClass =
  "rounded-full border border-line bg-white px-3 py-1 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt";
const frequentClass =
  "rounded-full border border-line bg-white px-2.5 py-1 text-xs text-navy hover:border-cobalt";

// Starter Admin pills: each one starts the work description with its own name.
const ADMIN_STARTERS = [
  "Calling / Follow-up",
  "Typing Letter / Correspondence",
  "Scanning & Binding",
  "Filing & Dispatch",
  "AI & Internal Ops",
  "Other Admin",
] as const;

const COUNT_CATEGORIES = ["STOCK_COUNT", "CASH_COUNT", "PPE_SIGHTING"];

// Work and Overtime are charged to a job; these two never are.
const NO_JOB = ["INTERNAL_AI_OPS", "TRAINING_CPD", "ACCOUNTING"];

export function EntryForm({
  action,
  date,
  ownJobs,
  firmJobs,
  pinnedIds = [],
  categories,
  companies = [],
  frequent = {},
  defaults,
  initialJobId,
  submitLabel,
}: {
  action: Action;
  date: string;
  // Jobs the person is assigned to.
  ownJobs: Option[];
  // Every open job, for people who may cover another file; null for everyone else.
  firmJobs: Option[] | null;
  pinnedIds?: string[];
  categories: Option[];
  // Companies an Accounting entry may name; empty for roles without Accounting.
  companies?: Option[];
  // The person's most repeated notes per category.
  frequent?: Record<string, string[]>;
  defaults?: Defaults;
  // The job to start with, when opened from a job's Log time button.
  initialJobId?: string;
  submitLabel: string;
}) {
  const [state, onSubmit, pending] = useFormAction(action);
  const ref = useRef<HTMLFormElement>(null);
  const jobFieldId = useId();
  const [category, setCategory] = useState(defaults?.category ?? categories[0]?.value ?? "WORK");
  // A job you cover but are not assigned to is only in the firm's list, so that list starts ticked.
  const covering = Boolean(initialJobId && !ownJobs.some((job) => job.value === initialJobId) && firmJobs?.some((job) => job.value === initialJobId));
  const [includeAll, setIncludeAll] = useState(Boolean(defaults?.includeAllFirm) || covering);
  useEffect(() => {
    if (state?.ok && !defaults) ref.current?.reset();
  }, [state, defaults]);

  const accounting = category === "ACCOUNTING";
  const noJob = NO_JOB.includes(category);
  const offered = includeAll && firmJobs ? firmJobs : ownJobs;
  // A count is only offered for jobs whose client needs it.
  const jobs = COUNT_CATEGORIES.includes(category) ? offered.filter((job) => job.counts?.includes(category)) : offered;
  const usable = categories.filter(
    (option) =>
      !COUNT_CATEGORIES.includes(option.value) ||
      option.value === category ||
      [...ownJobs, ...(firmJobs ?? [])].some((job) => job.counts?.includes(option.value)),
  );
  const pinned = pinnedIds.flatMap((id) => jobs.filter((job) => job.value === id));
  const isAdmin = category === "INTERNAL_AI_OPS" || accounting;
  const mine = frequent[category] ?? [];

  // The quick buttons fill the fields directly; there is no timer anywhere.
  const setField = (name: string, value: string) => {
    const field = ref.current?.elements.namedItem(name);
    if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement) field.value = value;
  };
  const writeNote = (text: string, replace: boolean) => {
    const field = ref.current?.elements.namedItem("note");
    if (!(field instanceof HTMLInputElement)) return;
    field.value = replace || !field.value.trim() ? text : `${field.value.trim()}; ${text}`;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  };

  return (
    <form ref={ref} onSubmit={onSubmit} className="flex max-w-3xl flex-col gap-4">
      <input type="hidden" name="date" value={date} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[2fr_1fr_1fr]">
        {accounting ? (
          <label className={labelClass}>
            Company (optional)
            <select name="clientId" defaultValue={defaults?.clientId ?? ""} className={inputClass}>
              <option value="">— No company —</option>
              {companies.map((company) => (
                <option key={company.value} value={company.value}>
                  {company.label}
                </option>
              ))}
            </select>
            <FieldError state={state} name="clientId" />
          </label>
        ) : (
        <div className={labelClass}>
          <label htmlFor={jobFieldId}>Job</label>
          <select
            id={jobFieldId}
            key={`${includeAll ? "firm" : "own"}|${COUNT_CATEGORIES.includes(category) ? category : ""}`}
            name="jobId"
            defaultValue={defaults?.jobId ?? initialJobId ?? ""}
            disabled={noJob}
            className={`${inputClass} disabled:bg-alabaster disabled:text-navy/50`}
          >
            <option value="">{noJob ? "— No job for this category —" : "— Choose a job —"}</option>
            {["Audit Jobs", "Tax Jobs"].map((group) => (
              <optgroup key={group} label={group}>
                {jobs
                  .filter((job) => (job.group ?? "Audit Jobs") === group)
                  .map((job) => (
                    <option key={job.value} value={job.value}>
                      {job.label}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
          <FieldError state={state} name="jobId" />
          {!noJob && pinned.length > 0 && (
            <span className="flex flex-wrap gap-1.5" aria-label="Recent jobs">
              {pinned.map((job) => (
                <button key={job.value} type="button" onClick={() => setField("jobId", job.value)} className={chipClass}>
                  {job.label}
                </button>
              ))}
            </span>
          )}
          {!noJob && firmJobs && (
            <label className="flex items-center gap-2 font-normal">
              <input
                type="checkbox"
                name="includeAllFirm"
                checked={includeAll}
                onChange={(event) => setIncludeAll(event.target.checked)}
                className="h-4 w-4 accent-cobalt"
              />
              Include all firm jobs
            </label>
          )}
        </div>
        )}
        <label className={labelClass}>
          Category
          <select
            name="category"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            className={inputClass}
          >
            {usable.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <FieldError state={state} name="category" />
        </label>
        <label className={labelClass}>
          Hours
          <input
            name="hours"
            type="number"
            step="0.25"
            min="0.25"
            max="24"
            required
            defaultValue={defaults?.hours}
            className={inputClass}
          />
          <FieldError state={state} name="hours" />
        </label>
      </div>
      <div className="flex flex-wrap gap-1.5" aria-label="Quick hours">
        {HOUR_PILLS.map((hours) => (
          <button key={hours} type="button" onClick={() => setField("hours", String(hours))} className={chipClass}>
            {hours}h
          </button>
        ))}
      </div>
      <label className={labelClass}>
        {isAdmin ? "Work Description" : "Note"}
        <input name="note" defaultValue={defaults?.note} required={isAdmin || category === "WORK" || category === "OT"} className={inputClass} />
        <FieldError state={state} name="note" />
        {isAdmin && (
          <span className="flex flex-wrap gap-1.5 font-normal" aria-label="Admin categories">
            {ADMIN_STARTERS.map((starter) => (
              <button key={starter} type="button" onClick={() => writeNote(`${starter} — `, true)} className={chipClass}>
                {starter}
              </button>
            ))}
          </span>
        )}
        {!isAdmin && !NO_JOB.includes(category) && (
          <span className="flex flex-wrap gap-1.5 font-normal">
            {NOTE_PRESETS.map((phrase) => (
              <button key={phrase} type="button" onClick={() => writeNote(phrase, false)} className={chipClass}>
                {phrase}
              </button>
            ))}
          </span>
        )}
        {mine.length > 0 && (
          <span className="flex flex-wrap items-center gap-1.5 font-normal" aria-label="Frequent notes">
            <span className="text-xs text-navy/70">Frequent:</span>
            {mine.map((phrase) => (
              <button key={phrase} type="button" onClick={() => writeNote(phrase, true)} className={frequentClass}>
                {phrase}
              </button>
            ))}
          </span>
        )}
      </label>
      <label className="flex items-center gap-2 text-sm font-medium text-navy">
        <input type="checkbox" name="aiAssisted" defaultChecked={defaults?.aiAssisted} className="h-4 w-4 accent-cobalt" />
        AI-assisted
      </label>
      <FieldError state={state} name="date" />
      <FormMessage state={state} />
      <button
        type="submit"
        disabled={pending}
        className="self-start rounded-md bg-cobalt px-5 py-2 text-sm font-semibold text-white hover:bg-navy disabled:opacity-50"
      >
        {pending ? "Saving…" : submitLabel}
      </button>
    </form>
  );
}

export function RemoveEntryButton({ action }: { action: () => Promise<FormState> }) {
  const [state, dispatch, pending] = useActionState<FormState>(() => action(), null);

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (window.confirm("Remove this entry?")) startTransition(() => dispatch());
        }}
        className="self-start text-sm font-medium text-navy underline hover:text-cobalt disabled:opacity-50"
      >
        Remove
      </button>
      {state && !state.ok && <FormMessage state={state} />}
    </div>
  );
}
