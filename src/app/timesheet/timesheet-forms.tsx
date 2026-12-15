"use client";

import { startTransition, useActionState, useEffect, useRef } from "react";
import { FieldError, FormMessage } from "@/components/form-message";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";
import { HOUR_PILLS, NOTE_PRESETS } from "@/lib/timesheet/week";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;
type Option = { value: string; label: string };
type Defaults = { category: string; jobId: string; hours: string; note: string; aiAssisted: boolean };

const inputClass = "rounded-md border border-line bg-white px-3 py-2 text-sm text-navy";
const labelClass = "flex flex-col gap-1.5 text-sm font-medium text-navy";
const chipClass =
  "rounded-full border border-line bg-white px-3 py-1 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt";

export function EntryForm({
  action,
  date,
  jobs,
  pinned = [],
  categories,
  defaults,
  submitLabel,
}: {
  action: Action;
  date: string;
  jobs: Option[];
  pinned?: Option[];
  categories: Option[];
  defaults?: Defaults;
  submitLabel: string;
}) {
  const [state, onSubmit, pending] = useFormAction(action);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok && !defaults) ref.current?.reset();
  }, [state, defaults]);

  // The quick buttons fill the fields directly; there is no timer anywhere.
  const setField = (name: string, value: string) => {
    const field = ref.current?.elements.namedItem(name);
    if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement) field.value = value;
  };
  const addToNote = (phrase: string) => {
    const field = ref.current?.elements.namedItem("note");
    if (field instanceof HTMLInputElement) field.value = field.value.trim() ? `${field.value.trim()}; ${phrase}` : phrase;
  };

  return (
    <form ref={ref} onSubmit={onSubmit} className="flex max-w-3xl flex-col gap-4">
      <input type="hidden" name="date" value={date} />
      <div className="grid grid-cols-[2fr_1fr_1fr] gap-4">
        <label className={labelClass}>
          Job
          <select name="jobId" defaultValue={defaults?.jobId ?? ""} className={inputClass}>
            <option value="">— No job (AI & Internal Ops, Training/CPD) —</option>
            {jobs.map((job) => (
              <option key={job.value} value={job.value}>
                {job.label}
              </option>
            ))}
          </select>
          <FieldError state={state} name="jobId" />
          {pinned.length > 0 && (
            <span className="flex flex-wrap gap-1.5" aria-label="Recent jobs">
              {pinned.map((job) => (
                <button key={job.value} type="button" onClick={() => setField("jobId", job.value)} className={chipClass}>
                  {job.label}
                </button>
              ))}
            </span>
          )}
        </label>
        <label className={labelClass}>
          Category
          <select name="category" defaultValue={defaults?.category ?? categories[0]?.value} className={inputClass}>
            {categories.map((category) => (
              <option key={category.value} value={category.value}>
                {category.label}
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
        Note
        <input name="note" defaultValue={defaults?.note} className={inputClass} />
        <FieldError state={state} name="note" />
        <span className="flex flex-wrap gap-1.5 font-normal">
          {NOTE_PRESETS.map((phrase) => (
            <button key={phrase} type="button" onClick={() => addToNote(phrase)} className={chipClass}>
              {phrase}
            </button>
          ))}
        </span>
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
