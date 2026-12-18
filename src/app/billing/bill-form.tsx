"use client";

import { useState } from "react";
import { FieldError, FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";

type Part = { name: "audit" | "tax"; label: string; detail: string; current: string; noCharge?: string };

// The amounts for the year, and the one total Admin is asked to bill.
export function CompanyBillForm({ action, parts }: { action: (state: FormState, formData: FormData) => Promise<FormState>; parts: Part[] }) {
  const [state, onSubmit, pending] = useFormAction(action);
  const [values, setValues] = useState<Record<string, string>>(Object.fromEntries(parts.map((part) => [part.name, part.current])));
  // A part ticked no charge counts as nothing and needs a reason.
  const [free, setFree] = useState<Record<string, boolean>>(Object.fromEntries(parts.map((part) => [part.name, Boolean(part.noCharge)])));
  const sum = parts.reduce((total, part) => total + (free[part.name] ? 0 : Number(values[part.name]) || 0), 0);

  return (
    <form onSubmit={onSubmit} className="flex flex-col items-start gap-3">
      <div className="flex flex-wrap gap-5">
        {parts.map((part) => (
          <div key={part.name} className="flex flex-col gap-2">
            <label className={labelClass}>
              {part.label} (RM)
              <span className="text-xs font-normal text-navy/80">{part.detail}</span>
              <input
                name={part.name}
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                disabled={free[part.name]}
                value={free[part.name] ? "" : values[part.name]}
                onChange={(event) => setValues({ ...values, [part.name]: event.target.value })}
                className={`${inputClass} !w-48`}
              />
              <FieldError state={state} name={part.name} />
            </label>
            <label className="flex items-center gap-2 text-sm font-normal text-navy">
              <input type="checkbox" name={`${part.name}NoCharge`} checked={free[part.name]} onChange={(event) => setFree({ ...free, [part.name]: event.target.checked })} />
              No charge
            </label>
            {free[part.name] && (
              <label className={labelClass}>
                Reason for no charge
                <input name={`${part.name}Reason`} defaultValue={part.noCharge ?? ""} maxLength={200} placeholder="e.g. Goodwill, billed under another job" className={`${inputClass} !w-72`} />
                <FieldError state={state} name={`${part.name}Reason`} />
              </label>
            )}
          </div>
        ))}
      </div>
      <p className="text-lg font-semibold text-navy">One bill: RM {sum.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "Sending…" : sum > 0 ? "Send to Admin to bill" : "Send to Admin as no charge"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}

// Admin work for a company that has changed auditor or is closing: one amount for Admin to bill, or no charge with a reason.
export function AdminWorkBillForm({ action, current }: { action: (state: FormState, formData: FormData) => Promise<FormState>; current: string }) {
  const [state, onSubmit, pending] = useFormAction(action);
  const [free, setFree] = useState(false);
  return (
    <form onSubmit={onSubmit} className="flex flex-col items-start gap-3">
      <label className={labelClass}>
        Amount to bill (RM)
        <input name="amount" type="number" inputMode="decimal" step="0.01" min="0.01" disabled={free} defaultValue={current} className={`${inputClass} !w-48`} />
        <FieldError state={state} name="amount" />
      </label>
      <label className="flex items-center gap-2 text-sm font-normal text-navy">
        <input type="checkbox" name="noCharge" checked={free} onChange={(event) => setFree(event.target.checked)} />
        No charge
      </label>
      {free && (
        <label className={labelClass}>
          Reason for no charge
          <input name="reason" maxLength={200} placeholder="e.g. Goodwill, clearance letter for a long-time client" className={`${inputClass} !w-96 max-w-full`} />
          <FieldError state={state} name="reason" />
        </label>
      )}
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "Sending…" : free ? "Send to Admin as no charge" : "Send to Admin to bill"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}
