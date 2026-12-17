"use client";

import { startTransition, useActionState, useId, useState } from "react";
import { FieldError, FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;
type Option = { value: string; label: string };

type FormGroup = { label: string; options: Option[] };

export function CreateTaxJobForm({
  action,
  groups,
  defaultForm,
  defaultYear,
  ideas,
  team,
}: {
  team?: TeamChoice;
  action: Action;
  groups: FormGroup[];
  defaultForm: string;
  defaultYear: number;
  ideas: readonly string[];
}) {
  const [state, onSubmit, pending] = useFormAction(action);
  const [form, setForm] = useState(defaultForm);
  const listId = useId();
  const isAppeal = form === "FORM_Q" || form === "FORM_N";
  return (
    <form onSubmit={onSubmit} className="flex max-w-4xl flex-wrap items-end gap-3">
      <label className={`${labelClass} min-w-72`}>
        Form or service
        <select name="form" value={form} onChange={(event) => setForm(event.target.value)} className={inputClass}>
          {groups.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <FieldError state={state} name="form" />
      </label>
      <label className={labelClass}>
        Year
        <input name="year" type="number" min="2000" max="2100" required defaultValue={defaultYear} className={`${inputClass} w-28`} />
        <FieldError state={state} name="year" />
      </label>
      {form === "OTHER" && (
        <label className={labelClass}>
          Service name
          <input name="title" list={listId} placeholder="e.g. RPGT: disposal of property" className={inputClass} />
          <datalist id={listId}>
            {ideas.map((idea) => (
              <option key={idea} value={idea} />
            ))}
          </datalist>
          <FieldError state={state} name="title" />
        </label>
      )}
      {isAppeal && (
        <label className={labelClass}>
          Date on the assessment notice
          <input name="noticeDate" type="date" required={form === "FORM_Q"} className={inputClass} />
          <FieldError state={state} name="noticeDate" />
        </label>
      )}
      {team && <TeamFields team={team} />}
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "Creating…" : "New tax job"}
      </button>
      <div className="basis-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function DueDateForm({
  action,
  reset,
  current,
  canReset,
}: {
  action: Action;
  reset: () => Promise<FormState>;
  current: string;
  canReset: boolean;
}) {
  const [state, onSubmit, pending] = useFormAction(action);
  const [resetState, dispatchReset, resetting] = useActionState<FormState>(() => reset(), null);
  return (
    <div className="flex flex-col gap-3">
      <form onSubmit={onSubmit} className="flex max-w-3xl flex-wrap items-end gap-3">
        <label className={labelClass}>
          Due date
          <input name="dueDate" type="date" required defaultValue={current} className={inputClass} />
          <FieldError state={state} name="dueDate" />
        </label>
        <label className={`${labelClass} min-w-64 flex-1`}>
          Reason
          <input name="reason" required placeholder="e.g. LHDN extension notice" className={inputClass} />
          <FieldError state={state} name="reason" />
        </label>
        <button type="submit" disabled={pending} className={primaryButtonClass}>
          {pending ? "Saving…" : "Change due date"}
        </button>
        {canReset && (
          <button
            type="button"
            disabled={resetting}
            onClick={() => startTransition(() => dispatchReset())}
            className={secondaryButtonClass}
          >
            Reset to calculated date
          </button>
        )}
      </form>
      <FormMessage state={state} />
      <FormMessage state={resetState} />
    </div>
  );
}

export function TaxExtrasForm({
  action,
  defaults,
  eaOptions,
  canEdit,
}: {
  action: Action;
  defaults: { eaStatus: string; hasRentalIncome: boolean; rentalStatementDone: boolean };
  eaOptions: Option[];
  canEdit: boolean;
}) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex max-w-3xl flex-col gap-4">
      <label className={labelClass}>
        Form EA (employer&rsquo;s statement)
        <select name="eaStatus" defaultValue={defaults.eaStatus} disabled={!canEdit} className={inputClass}>
          {eaOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <FieldError state={state} name="eaStatus" />
      </label>
      <label className="flex items-center gap-2 text-sm font-medium text-navy">
        <input type="checkbox" name="hasRentalIncome" defaultChecked={defaults.hasRentalIncome} disabled={!canEdit} className="h-4 w-4 accent-cobalt" />
        Has rental income
      </label>
      <label className="flex items-center gap-2 text-sm font-medium text-navy">
        <input type="checkbox" name="rentalStatementDone" defaultChecked={defaults.rentalStatementDone} disabled={!canEdit} className="h-4 w-4 accent-cobalt" />
        Rental income statement prepared
      </label>
      <FormMessage state={state} />
      {canEdit && (
        <button type="submit" disabled={pending} className={`${primaryButtonClass} self-start`}>
          {pending ? "Saving…" : "Save"}
        </button>
      )}
    </form>
  );
}

export function FormEFieldsForm({
  action,
  defaults,
  canEdit,
}: {
  action: Action;
  defaults: { hasEmployees: string; employerENo: string; formEService: string };
  canEdit: boolean;
}) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex max-w-3xl flex-wrap items-end gap-3">
      <label className={labelClass}>
        Has employees
        <select name="hasEmployees" defaultValue={defaults.hasEmployees} disabled={!canEdit} className={inputClass}>
          <option value="NOT_CHECKED">Not checked</option>
          <option value="YES">Yes</option>
          <option value="NO">No</option>
        </select>
        <FieldError state={state} name="hasEmployees" />
      </label>
      <label className={labelClass}>
        E number
        <input name="employerENo" defaultValue={defaults.employerENo} disabled={!canEdit} placeholder="Employer E number" className={inputClass} />
        <FieldError state={state} name="employerENo" />
      </label>
      <label className={labelClass}>
        Form E service
        <select name="formEService" defaultValue={defaults.formEService} disabled={!canEdit} className={inputClass}>
          <option value="">Not set</option>
          <option value="OURS">Ours</option>
          <option value="CLIENT">Client does it</option>
        </select>
        <FieldError state={state} name="formEService" />
      </label>
      {canEdit && (
        <button type="submit" disabled={pending} className={primaryButtonClass}>
          {pending ? "Saving…" : "Save"}
        </button>
      )}
      <div className="basis-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function OpenFormEForm({ action, defaultYear }: { action: Action; defaultYear: number }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      <label className={labelClass}>
        Calendar year
        <input name="year" type="number" min="2000" max="2100" required defaultValue={defaultYear} className={`${inputClass} w-28`} />
      </label>
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        {pending ? "Opening…" : "Open Form E jobs"}
      </button>
      <div className="basis-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function RevisionDateForm({ action, current }: { action: Action; current: string }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-2">
      <label className={labelClass}>
        Answer wanted by
        <input name="dueOn" type="date" required defaultValue={current} className={`${inputClass} w-44`} />
      </label>
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        {pending ? "Saving…" : "Save date"}
      </button>
      <FieldError state={state} name="dueOn" />
    </form>
  );
}

export function RevisionAnswerForm({ action, answer, label }: { action: Action; answer: "REVISED" | "NO_CHANGE"; label: string }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-1">
      <input type="hidden" name="answer" value={answer} />
      <button type="submit" disabled={pending} className={answer === "REVISED" ? primaryButtonClass : secondaryButtonClass}>
        {pending ? "Saving…" : label}
      </button>
      <FormMessage state={state} />
    </form>
  );
}

// One click opens the Form C job for the audit's own year, whatever stage the audit is at.
export function OpenFormCButton({ action, year }: { action: Action; year: number }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2">
      <input type="hidden" name="form" value="FORM_C" />
      <input type="hidden" name="year" value={year} />
      <button type="submit" disabled={pending} className={`self-start ${primaryButtonClass}`}>
        Open Tax Job
      </button>
      <FieldError state={state} name="year" />
      <FormMessage state={state} />
    </form>
  );
}
import { TeamFields, type TeamChoice } from "../jobs/team-fields";
