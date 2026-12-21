"use client";

import { FormMessage } from "@/components/form-message";
import { secondaryButtonClass, StatusPill } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";
import { BASIS_LABELS } from "@/lib/periods/dates";
import type { PeriodRow } from "@/lib/periods/service";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;
const show = (iso: string) => iso.split("-").reverse().join("/");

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

// The company's financial periods. A date that was only worked out is marked so a Manager can check and confirm it.
export function PeriodsCardBody({ rows, canConfirm, showJobs, action }: { rows: PeriodRow[]; canConfirm: boolean; showJobs: boolean; action: Action }) {
  if (rows.length === 0) return <p className="text-sm text-navy/70">No financial period is recorded yet. One is added when the first job is opened.</p>;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-navy/70">Each job keeps the year end it was opened with, even if the company&rsquo;s year end changes later.</p>
      <ul className="divide-y divide-navy/10">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <div>
              <span className="font-semibold text-navy">Year end {show(row.endsOn)}</span>
              {showJobs && (row.audit || row.tax.length > 0) && (
                <span className="ml-2 text-navy/70">
                  {[row.audit ? "Audit" : null, ...row.tax.map((job) => job.form.replace("_", " "))].filter(Boolean).join(", ")}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <StatusPill tone={row.basis === "DERIVED" ? "gold" : "cobalt"}>{BASIS_LABELS[row.basis]}</StatusPill>
              {row.basis === "DERIVED" && canConfirm && <Confirm periodId={row.id} action={action} />}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
