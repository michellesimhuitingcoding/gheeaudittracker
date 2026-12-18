"use client";

import { FieldError, FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;
type Option = { value: string; label: string };

export function CreateClosureForm({
  action,
  clients,
  types,
  today,
}: {
  action: Action;
  clients: Option[];
  types: Option[];
  today: string;
}) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="grid max-w-4xl grid-cols-1 gap-4 md:grid-cols-2">
      <label className={labelClass}>
        Client
        <select name="clientId" required defaultValue="" className={inputClass}>
          <option value="" disabled>
            Choose a client
          </option>
          {clients.map((client) => (
            <option key={client.value} value={client.value}>
              {client.label}
            </option>
          ))}
        </select>
        <FieldError state={state} name="clientId" />
      </label>
      <label className={labelClass}>
        Type
        <select name="type" required defaultValue="" className={inputClass}>
          <option value="" disabled>
            Strike off or winding up
          </option>
          {types.map((type) => (
            <option key={type.value} value={type.value}>
              {type.label}
            </option>
          ))}
        </select>
        <FieldError state={state} name="type" />
      </label>
      <label className={labelClass}>
        Application date
        <input name="applicationDate" type="date" required defaultValue={today} className={inputClass} />
        <FieldError state={state} name="applicationDate" />
      </label>
      <label className={labelClass}>
        Cessation of business date (if known)
        <input name="cessationDate" type="date" className={inputClass} />
        <FieldError state={state} name="cessationDate" />
      </label>
      <label className={`${labelClass} md:col-span-2`}>
        Notes
        <textarea name="notes" rows={2} className={inputClass} />
        <FieldError state={state} name="notes" />
      </label>
      {state && !state.ok && state.fieldErrors?.confirmOutstanding && (
        <label className="flex items-start gap-2 rounded-md border border-gold p-3 text-sm text-navy md:col-span-2">
          <input type="checkbox" name="confirmOutstanding" className="mt-1" />
          {state.fieldErrors.confirmOutstanding[0]}
        </label>
      )}
      <div className="flex flex-col gap-2 md:col-span-2">
        <button type="submit" disabled={pending} className={`${primaryButtonClass} self-start`}>
          {pending ? "Opening…" : "Open case"}
        </button>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export type ClosureDetails = {
  applicationDate: string;
  cessationDate: string;
  ssmReference: string;
  lhdnClearanceRef: string;
  gazetteDate: string;
  liquidatorName: string;
  notes: string;
};

export function ClosureDetailsForm({
  action,
  values,
  windingUp,
  editable,
}: {
  action: Action;
  values: ClosureDetails;
  windingUp: boolean;
  editable: boolean;
}) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="grid max-w-4xl grid-cols-1 gap-4 md:grid-cols-2">
      <fieldset disabled={!editable} className="contents">
        <label className={labelClass}>
          Application date
          <input name="applicationDate" type="date" required defaultValue={values.applicationDate} className={inputClass} />
          <FieldError state={state} name="applicationDate" />
        </label>
        <label className={labelClass}>
          Cessation of business date
          <input name="cessationDate" type="date" defaultValue={values.cessationDate} className={inputClass} />
          <FieldError state={state} name="cessationDate" />
        </label>
        <label className={labelClass}>
          SSM reference (MyCoID, Section 550 submission or lodgement)
          <input name="ssmReference" defaultValue={values.ssmReference} className={inputClass} />
          <FieldError state={state} name="ssmReference" />
        </label>
        <label className={labelClass}>
          LHDN clearance reference (tax clearance letter, CP21, CP22B or e-SPC)
          <input name="lhdnClearanceRef" defaultValue={values.lhdnClearanceRef} className={inputClass} />
          <FieldError state={state} name="lhdnClearanceRef" />
        </label>
        <label className={labelClass}>
          Gazette publication date
          <input name="gazetteDate" type="date" defaultValue={values.gazetteDate} className={inputClass} />
          <FieldError state={state} name="gazetteDate" />
        </label>
        {windingUp && (
          <label className={labelClass}>
            Liquidator
            <input name="liquidatorName" defaultValue={values.liquidatorName} className={inputClass} />
            <FieldError state={state} name="liquidatorName" />
          </label>
        )}
        <label className={`${labelClass} md:col-span-2`}>
          Notes
          <textarea name="notes" rows={3} defaultValue={values.notes} className={inputClass} />
          <FieldError state={state} name="notes" />
        </label>
      </fieldset>
      {editable && (
        <div className="flex flex-col gap-2 md:col-span-2">
          <button type="submit" disabled={pending} className={`${primaryButtonClass} self-start`}>
            {pending ? "Saving…" : "Save details"}
          </button>
          <FormMessage state={state} />
        </div>
      )}
    </form>
  );
}

export function ClosureMoveForm({ action, fromStage, toLabel }: { action: Action; fromStage: string; toLabel: string }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex max-w-3xl flex-wrap items-end gap-3">
      <input type="hidden" name="fromStage" value={fromStage} />
      <label className={`${labelClass} min-w-64 flex-1`}>
        Note (optional)
        <input name="note" className={inputClass} />
        <FieldError state={state} name="note" />
      </label>
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "Moving…" : `Move to ${toLabel}`}
      </button>
      <div className="basis-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function WithdrawClosureForm({ action }: { action: Action }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      <label className={`${labelClass} min-w-64 flex-1`}>
        Reason
        <input name="reason" required maxLength={500} className={inputClass} />
        <FieldError state={state} name="reason" />
      </label>
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        Withdraw case
      </button>
      <div className="w-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}
