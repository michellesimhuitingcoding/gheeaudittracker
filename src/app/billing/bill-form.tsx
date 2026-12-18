"use client";

import { useState } from "react";
import { FieldError, FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";

type Part = { name: "audit" | "tax"; label: string; detail: string; current: string };

// The amounts for the year, and the one total Admin is asked to bill.
export function CompanyBillForm({ action, parts }: { action: (state: FormState, formData: FormData) => Promise<FormState>; parts: Part[] }) {
  const [state, onSubmit, pending] = useFormAction(action);
  const [values, setValues] = useState<Record<string, string>>(Object.fromEntries(parts.map((part) => [part.name, part.current])));
  const sum = parts.reduce((total, part) => total + (Number(values[part.name]) || 0), 0);

  return (
    <form onSubmit={onSubmit} className="flex flex-col items-start gap-3">
      <div className="flex flex-wrap gap-5">
        {parts.map((part) => (
          <label key={part.name} className={labelClass}>
            {part.label} (RM)
            <span className="text-xs font-normal text-navy/60">{part.detail}</span>
            <input
              name={part.name}
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0.01"
              value={values[part.name]}
              onChange={(event) => setValues({ ...values, [part.name]: event.target.value })}
              className={`${inputClass} !w-48`}
            />
            <FieldError state={state} name={part.name} />
          </label>
        ))}
      </div>
      <p className="text-lg font-semibold text-navy">One bill: RM {sum.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "Sending…" : "Send to Admin to bill"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}

// Admin work for a closed company: an amount for Admin to bill, or no charge.
export function AdminWorkBillForm({
  action,
  timeCost,
  current,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  timeCost: string;
  current: string;
}) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-col items-start gap-3">
      <label className={labelClass}>
        Amount to bill (RM)
        <span className="text-xs font-normal text-navy/60">time cost {timeCost}</span>
        <input name="amount" type="number" inputMode="decimal" step="0.01" min="0.01" defaultValue={current} className={`${inputClass} !w-48`} />
        <FieldError state={state} name="amount" />
      </label>
      <div className="flex flex-wrap gap-3">
        <button type="submit" name="decision" value="send" disabled={pending} className={primaryButtonClass}>
          {pending ? "Sending…" : "Send to Admin to bill"}
        </button>
        <button type="submit" name="decision" value="none" disabled={pending} className={secondaryButtonClass}>
          No charge
        </button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
