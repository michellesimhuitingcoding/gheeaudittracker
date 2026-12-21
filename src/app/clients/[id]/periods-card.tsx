"use client";

import { useState } from "react";
import { FieldError, FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass, StatusPill } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";
import { BASIS_LABELS, PERIOD_SOURCE_LABELS, PERIOD_SOURCES } from "@/lib/periods/dates";
import type { PeriodRow } from "@/lib/periods/service";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;
const show = (iso: string) => iso.split("-").reverse().join("/");
const when = (isoTime: string) => new Date(isoTime).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

const START_FROM: Record<PeriodRow["startFrom"], string> = {
  recorded: "start recorded",
  previous: "start is the day after the period before",
  incorporated: "start is the incorporation date",
  unknown: "start not known",
};
const KIND: Record<PeriodRow["kind"], string> = { normal: "12 months", short: "short period", long: "long period", unknown: "length not known" };

function Confirm({ periodId, action }: { periodId: string; action: Action }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-1">
      <input type="hidden" name="periodId" value={periodId} />
      <button type="submit" disabled={pending} className={secondaryButtonClass}>{pending ? "Saving…" : "Confirm this date"}</button>
      <FormMessage state={state} />
    </form>
  );
}

function Correct({ row, action }: { row: PeriodRow; action: Action }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="mt-2 grid gap-3 rounded border border-navy/15 bg-white p-3 sm:grid-cols-2">
      <input type="hidden" name="periodId" value={row.id} />
      <input type="hidden" name="expectedEndsOn" value={row.endsOn} />
      <input type="hidden" name="expectedStartsOn" value={row.recordedStart ?? ""} />
      <input type="hidden" name="shownStartsOn" value={row.startsOn ?? ""} />
      <label className="flex flex-col gap-1">
        <span className={labelClass}>Period start</span>
        <input type="date" name="startsOn" defaultValue={row.startsOn ?? ""} className={inputClass} />
        <FieldError state={state} name="startsOn" />
      </label>
      <label className="flex flex-col gap-1">
        <span className={labelClass}>Year end</span>
        <input type="date" name="endsOn" defaultValue={row.endsOn} className={inputClass} />
        <FieldError state={state} name="endsOn" />
      </label>
      <label className="flex flex-col gap-1">
        <span className={labelClass}>Where the date comes from</span>
        <select name="source" defaultValue="" className={inputClass}>
          <option value="" disabled>Choose…</option>
          {PERIOD_SOURCES.map((source) => <option key={source} value={source}>{PERIOD_SOURCE_LABELS[source]}</option>)}
        </select>
        <FieldError state={state} name="source" />
      </label>
      <label className="flex flex-col gap-1">
        <span className={labelClass}>Source note (which document)</span>
        <input name="sourceNote" maxLength={200} className={inputClass} />
        <FieldError state={state} name="sourceNote" />
      </label>
      <label className="flex flex-col gap-1 sm:col-span-2">
        <span className={labelClass}>Reason for the correction</span>
        <input name="reason" maxLength={200} className={inputClass} />
        <FieldError state={state} name="reason" />
      </label>
      <div className="flex flex-col gap-2 sm:col-span-2">
        <button type="submit" disabled={pending} className={primaryButtonClass}>{pending ? "Saving…" : "Save correction"}</button>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

function Row({ row, canCorrect, showJobs, confirm, correct }: { row: PeriodRow; canCorrect: boolean; showJobs: boolean; confirm: Action; correct: Action }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="py-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="font-semibold text-navy">{row.startsOn ? `${show(row.startsOn)} to ` : "Year end "}{show(row.endsOn)}</span>
          <span className="ml-2 text-navy/70">
            {KIND[row.kind]}{row.months !== null && row.kind !== "normal" ? ` (${row.months} months)` : ""}
            {row.startFrom !== "recorded" ? `, ${START_FROM[row.startFrom]}` : ""}
          </span>
          {showJobs && (row.audit || row.tax.length > 0) && (
            <span className="ml-2 text-navy/70">· {[row.audit ? "Audit" : null, ...row.tax.map((job) => job.form.replace("_", " "))].filter(Boolean).join(", ")}</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <StatusPill tone={row.basis === "DERIVED" ? "gold" : "cobalt"}>{BASIS_LABELS[row.basis]}</StatusPill>
          {row.basis === "DERIVED" && canCorrect && <Confirm periodId={row.id} action={confirm} />}
          {canCorrect && <button type="button" onClick={() => setOpen((v) => !v)} className={secondaryButtonClass}>{open ? "Close" : "Correct dates"}</button>}
        </div>
      </div>
      {open && canCorrect && <Correct row={row} action={correct} />}
      {row.changes.length > 0 && (
        <details className="mt-1 text-navy/80">
          <summary className="cursor-pointer">History of corrections ({row.changes.length})</summary>
          <ul className="mt-1 list-disc pl-5">
            {row.changes.map((change, index) => (
              <li key={index}>
                {change.field === "endsOn" ? "Year end" : "Start"}: {change.from ? show(change.from) : "not recorded"} → {change.to ? show(change.to) : "not recorded"}. {PERIOD_SOURCE_LABELS[change.source]}
                {change.sourceNote ? ` (${change.sourceNote})` : ""}. Reason: {change.reason}. {change.by}, {when(change.at)}.
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

// The company's financial periods. A date that was only worked out is marked so a Manager can check and confirm it,
// and an authorised person can correct any date with its source and reason.
export function PeriodsCardBody({ rows, canCorrect, showJobs, confirm, correct }: { rows: PeriodRow[]; canCorrect: boolean; showJobs: boolean; confirm: Action; correct: Action }) {
  if (rows.length === 0) return <p className="text-sm text-navy/70">No financial period is recorded yet. One is added when the first job is opened.</p>;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-navy/70">Each job keeps the year end it was opened with, even if the company&rsquo;s year end changes later. A start date is only shown when it is known.</p>
      <ul className="divide-y divide-navy/10">
        {rows.map((row) => <Row key={row.id} row={row} canCorrect={canCorrect} showJobs={showJobs} confirm={confirm} correct={correct} />)}
      </ul>
    </div>
  );
}
