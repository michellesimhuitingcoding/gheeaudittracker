"use client";

import { useEffect, useRef } from "react";
import { FieldError, FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";
import { MAX_NOTE_LENGTH } from "@/lib/notes/schema";
import { NOTE_PRESETS } from "@/lib/timesheet/week";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;
const QUICK_HOURS = [0.5, 1, 2, 4] as const;

// A progress note and today's hours in one step. Either can be left empty.
export function QuickUpdateForm({ action, checkInNote }: { action: Action; checkInNote?: boolean }) {
  const [state, onSubmit, pending] = useFormAction(action);
  const ref = useRef<HTMLFormElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const hoursRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (state?.ok) ref.current?.reset();
  }, [state]);

  return (
    <form ref={ref} onSubmit={onSubmit} className="flex max-w-xl flex-col gap-3">
      <label className={labelClass}>
        What did you do?
        <textarea name="note" rows={3} maxLength={MAX_NOTE_LENGTH} ref={noteRef} className={inputClass} />
        <FieldError state={state} name="note" />
      </label>
      <div className="flex flex-wrap gap-1.5" aria-label="Note suggestions">
        {NOTE_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => {
              const field = noteRef.current;
              if (field) field.value = field.value ? `${field.value.trimEnd()}, ${preset.toLowerCase()}` : preset;
            }}
            className="rounded-full border border-line bg-white px-2.5 py-1 text-xs font-medium text-navy hover:border-cobalt"
          >
            {preset}
          </button>
        ))}
      </div>
      <label className={labelClass}>
        Hours spent today
        <input name="hours" type="number" inputMode="decimal" step="0.25" min="0" ref={hoursRef} className={`${inputClass} !w-32`} />
        <FieldError state={state} name="hours" />
      </label>
      <div className="flex flex-wrap gap-1.5" aria-label="Hours">
        {QUICK_HOURS.map((hours) => (
          <button
            key={hours}
            type="button"
            onClick={() => {
              if (hoursRef.current) hoursRef.current.value = String(hours);
            }}
            className="rounded-full border border-line bg-white px-3 py-1 text-xs font-medium text-navy hover:border-cobalt"
          >
            {hours} h
          </button>
        ))}
      </div>
      <p className="text-xs text-navy/60">
        The hours go on your timesheet for today as Work on this job.
        {checkInNote && " This also counts as working on it today."}
      </p>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={primaryButtonClass}>
          {pending ? "Saving…" : "Save update"}
        </button>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
