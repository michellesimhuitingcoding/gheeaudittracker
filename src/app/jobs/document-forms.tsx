"use client";

import { useEffect, useRef } from "react";
import { FieldError, FormMessage } from "@/components/form-message";
import { useFormAction } from "@/components/use-form-action";
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import type { FormState } from "@/lib/form-state";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

const SUGGESTIONS = ["Accounts", "Bank statements", "Sales invoices", "Purchase invoices", "Payment vouchers", "Payroll records", "Fixed asset records", "Stock list"];

export function AddDocumentForm({
  action,
  today,
  accounts = true,
  suggestions = SUGGESTIONS,
}: {
  action: Action;
  today: string;
  // Audit jobs mark which entry is the accounts.
  accounts?: boolean;
  suggestions?: readonly string[];
}) {
  const [state, onSubmit, pending] = useFormAction(action);
  const form = useRef<HTMLFormElement>(null);
  // Start the next line clean, so the "accounts" tick is not carried over.
  useEffect(() => {
    if (state?.ok) form.current?.reset();
  }, [state]);

  return (
    <form ref={form} onSubmit={onSubmit} className="flex max-w-sm flex-col gap-3">
      <label className={labelClass}>
        Document
        <input name="name" required maxLength={200} list="document-names" className={inputClass} />
        <datalist id="document-names">
          {suggestions.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <FieldError state={state} name="name" />
      </label>
      <label className={labelClass}>
        Date received
        <input name="receivedOn" type="date" required defaultValue={today} max={today} className={`${inputClass} !w-48`} />
        <FieldError state={state} name="receivedOn" />
      </label>
      {accounts && (
        <label className="flex items-center gap-2 text-sm text-navy">
          <input name="isAccounts" type="checkbox" /> These are the accounts
        </label>
      )}
      <button type="submit" disabled={pending} className={`${primaryButtonClass} self-start`}>
        {pending ? "Saving…" : "Add document"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}

export function RemoveDocumentButton({ action, name }: { action: Action; name: string }) {
  const [state, onSubmit, pending] = useFormAction(action);

  return (
    <form onSubmit={onSubmit} className="flex flex-col items-start gap-1">
      <button type="submit" disabled={pending} aria-label={`Remove ${name}`} className={secondaryButtonClass}>
        {pending ? "Removing…" : "Remove"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}
