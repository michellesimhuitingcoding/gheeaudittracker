"use client";

import { useState } from "react";
import { FieldError, FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;
type Person = { id: string; name: string };
type Team = { since: string; partner: string | null; manager: string | null; joint: (string | null)[]; pic: string | null; assisting: (string | null)[] } | null;
export type ServiceTeamsData = {
  per: { AUDIT: Team; TAX: Team };
  history: { id: string; service: string; from: string; separate: boolean; reason: string; by: string; at: string }[];
  shared: { partner: string | null; manager: string | null; joint: string[]; pic: string | null; assisting: string[] };
};
const show = (iso: string) => iso.split("-").reverse().join("/");
const label = (s: string) => (s === "AUDIT" ? "Audit" : "Tax");

function Column({ title, team, shared }: { title: string; team: Team; shared: ServiceTeamsData["shared"] }) {
  const t = team ?? { partner: shared.partner, manager: shared.manager, joint: shared.joint, pic: shared.pic, assisting: shared.assisting, since: "" };
  return (
    <div className="rounded-md border border-line bg-white p-3 text-sm">
      <p className="font-semibold">
        {title} <span className="ml-1 rounded-full border border-line bg-alabaster px-2 py-0.5 text-xs font-normal">{team ? `Separate team since ${show(team.since)}` : "Shared team"}</span>
      </p>
      <dl className="mt-2 grid grid-cols-[8rem_1fr] gap-y-1">
        <dt className="text-muted">Partner</dt><dd>{t.partner ?? "As the company"}</dd>
        <dt className="text-muted">Manager</dt><dd>{t.manager ?? "—"}{t.joint.length > 0 ? ` (joint: ${t.joint.join(", ")})` : ""}</dd>
        <dt className="text-muted">Person in charge</dt><dd>{t.pic ?? "—"}</dd>
        <dt className="text-muted">Assisting staff</dt><dd>{t.assisting.length ? t.assisting.join(", ") : "—"}</dd>
      </dl>
    </div>
  );
}

function SetForm({ action, people, today, service }: { action: Action; people: { partners: Person[]; managers: Person[]; staff: Person[] }; today: string; service: "AUDIT" | "TAX" }) {
  const [state, onSubmit, pending] = useFormAction(action);
  const sel = (name: string, list: Person[], required = false, ph = "Choose") => (
    <select name={name} required={required} defaultValue="" className={inputClass}>
      <option value="">{ph}</option>
      {list.map((p) => (<option key={p.id} value={p.id}>{p.name}</option>))}
    </select>
  );
  return (
    <form onSubmit={onSubmit} className="mt-3 flex flex-col gap-3 rounded-md border border-line bg-alabaster p-3">
      <input type="hidden" name="service" value={service} />
      <p className="text-sm font-semibold">{label(service)} team</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelClass}>Partner{sel("partnerId", people.partners, false, "Same as the company")}</label>
        <label className={labelClass}>Manager{sel("managerId", people.managers, true)}<FieldError state={state} name="managerId" /></label>
        <label className={labelClass}>Joint Manager (optional){sel("joint1", people.managers, false, "None")}</label>
        <label className={labelClass}>Second joint Manager (optional){sel("joint2", people.managers, false, "None")}</label>
        <label className={labelClass}>Person in charge{sel("seniorId", people.staff, false, "None")}</label>
        <label className={labelClass}>Assisting staff
          <select name="assisting" multiple className={`${inputClass} h-28`}>{people.staff.map((p) => (<option key={p.id} value={p.id}>{p.name}</option>))}</select>
        </label>
        <label className={labelClass}>Effective from<input type="date" name="effectiveFrom" required defaultValue={today} className={inputClass} /></label>
        <label className={labelClass}>Reason (required)<input name="reason" required minLength={3} maxLength={200} className={inputClass} /></label>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="includesOpenJobs" /> Also apply to jobs already open (otherwise only jobs for periods starting on or after the date)</label>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={primaryButtonClass}>{pending ? "Saving…" : `Save ${label(service)} team`}</button>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

function ClearForm({ action, today, service }: { action: Action; today: string; service: "AUDIT" | "TAX" }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="mt-2 flex flex-wrap items-end gap-2 text-sm">
      <input type="hidden" name="service" value={service} />
      <label className={labelClass}>From<input type="date" name="effectiveFrom" required defaultValue={today} className={`${inputClass} !w-40`} /></label>
      <label className={labelClass}>Reason<input name="reason" required minLength={3} className={`${inputClass} !w-56`} /></label>
      <button type="submit" disabled={pending} className={secondaryButtonClass}>{pending ? "Saving…" : `Return ${label(service)} to the shared team`}</button>
      <FormMessage state={state} />
    </form>
  );
}

export function ServiceTeamsCardBody({ data, canSet, people, today, setAction, clearAction }: { data: ServiceTeamsData; canSet: boolean; people: { partners: Person[]; managers: Person[]; staff: Person[] }; today: string; setAction: Action; clearAction: Action }) {
  const [open, setOpen] = useState<"AUDIT" | "TAX" | null>(null);
  return (
    <div>
      <p className="text-sm text-muted">The shared team is the default. A separate Audit or Tax team applies only to jobs from the date set; earlier jobs keep the team recorded on them. A service Partner is not a signing Partner unless set as one today.</p>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <Column title="Audit" team={data.per.AUDIT} shared={data.shared} />
        <Column title="Tax" team={data.per.TAX} shared={data.shared} />
      </div>
      {canSet ? (
        <div className="mt-3">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setOpen(open === "AUDIT" ? null : "AUDIT")} className={secondaryButtonClass}>Set separate Audit team</button>
            <button type="button" onClick={() => setOpen(open === "TAX" ? null : "TAX")} className={secondaryButtonClass}>Set separate Tax team</button>
          </div>
          {open && <SetForm key={open} action={setAction} people={people} today={today} service={open} />}
          {(data.per.AUDIT || data.per.TAX) && (
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer font-semibold text-link">Return a service to the shared team</summary>
              {data.per.AUDIT && <ClearForm action={clearAction} today={today} service="AUDIT" />}
              {data.per.TAX && <ClearForm action={clearAction} today={today} service="TAX" />}
            </details>
          )}
        </div>
      ) : (
        <p className="mt-3 text-xs text-muted">Only a Partner or the Master Admin can set a separate team.</p>
      )}
      {data.history.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-semibold text-link">History ({data.history.length})</summary>
          <ul className="mt-2 flex flex-col gap-1">
            {data.history.map((h) => (<li key={h.id}>{show(h.at)}: {label(h.service)} {h.separate ? "separate team" : "back to the shared team"} from {show(h.from)}. Reason: {h.reason}. By: {h.by}.</li>))}
          </ul>
        </details>
      )}
    </div>
  );
}
