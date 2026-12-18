"use client";

import { FieldError, FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

// Who handles the bookkeeping: a home staff member or a team member. Leave both empty for nobody.
export function BookkeeperForm({ action, name, phone }: { action: Action; name: string; phone: string }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3 text-sm text-navy">
      <label className={labelClass}>
        Bookkeeping by (name)
        <input name="name" defaultValue={name} maxLength={120} placeholder="Home staff or team member" className={`${inputClass} !w-64`} />
        <FieldError state={state} name="name" />
      </label>
      <label className={labelClass}>
        Phone
        <input name="phone" defaultValue={phone} maxLength={30} inputMode="tel" className={`${inputClass} !w-44`} />
        <FieldError state={state} name="phone" />
      </label>
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "Saving…" : "Save"}
      </button>
      <div className="w-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

type BillDefaults = { category: string; billedOn: string; amount: string; invoiceNo: string; note: string };

export function BookkeepingBillForm({ action, defaults, submitLabel }: { action: Action; defaults?: BillDefaults; submitLabel: string }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3 text-sm text-navy">
      <label className={labelClass}>
        Category
        <select name="category" defaultValue={defaults?.category ?? "BOOKKEEPING"} className={`${inputClass} !w-40`}>
          <option value="BOOKKEEPING">Bookkeeping</option>
          <option value="OTHERS">Others</option>
        </select>
        <FieldError state={state} name="category" />
      </label>
      <label className={labelClass}>
        Invoice date
        <input name="billedOn" type="date" required defaultValue={defaults?.billedOn} className={`${inputClass} !w-44`} />
        <FieldError state={state} name="billedOn" />
      </label>
      <label className={labelClass}>
        Amount (RM)
        <input name="amount" type="number" inputMode="decimal" step="0.01" min="0.01" required defaultValue={defaults?.amount} className={`${inputClass} !w-40`} />
        <FieldError state={state} name="amount" />
      </label>
      <label className={labelClass}>
        Invoice no.
        <input name="invoiceNo" required maxLength={40} defaultValue={defaults?.invoiceNo} className={`${inputClass} !w-40`} />
        <FieldError state={state} name="invoiceNo" />
      </label>
      <label className={labelClass}>
        Note (optional)
        <input name="note" maxLength={200} defaultValue={defaults?.note} placeholder="Quotation no.; required for Others" className={`${inputClass} !w-64`} />
        <FieldError state={state} name="note" />
      </label>
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "Saving…" : submitLabel}
      </button>
      <div className="w-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}
