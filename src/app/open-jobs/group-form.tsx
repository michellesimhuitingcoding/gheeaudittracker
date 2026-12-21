"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import { FormMessage } from "@/components/form-message";
import { DataTable, StatusPill, inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import type { PersonOption } from "@/lib/clients/queries";
import type { FormState } from "@/lib/form-state";
import { StaffPicker } from "../clients/staff-picker";

export type OpenRow = {
  key: string;
  clientId: string;
  client: string;
  year: number;
  yearEnd: string;
  form: string | null;
  label: string;
  detail: string;
  status: string;
  tone: "alert" | "gold" | "muted";
  hint: string | null;
  warning: string | null;
  seniorId: string;
  // Sales and agreed fees as text, for the Manager only. Absent when the viewer may not see them.
  commercial?: { sales: string | null; audit: string | null; tax: string | null };
};
type Count = { value: string; label: string };

// The whole Open jobs list in one place: tick the jobs, choose who handles them, open them.
export function OpenList({
  action,
  rows,
  seniors,
  assignable,
  counts,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  rows: OpenRow[];
  seniors: PersonOption[];
  assignable: PersonOption[];
  counts: Count[];
}) {
  const [state, dispatch, pending] = useActionState(action, null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  // The person chosen for all of them, and any row changed on its own.
  const [all, setAll] = useState("");
  const [own, setOwn] = useState<Record<string, string>>({});
  const nameOf = (id: string) => seniors.find((person) => person.id === id)?.name ?? "";
  const picFor = (row: OpenRow) => own[row.key] ?? (all || row.seniorId);
  const chosen = rows.filter((row) => ticked.has(row.key));
  const anyAudit = chosen.some((row) => row.form === null);

  const toggle = (key: string) => {
    const next = new Set(ticked);
    if (!next.delete(key)) next.add(key);
    setTicked(next);
  };

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const items = chosen.map((row) => ({ clientId: row.clientId, year: row.year, periodEnd: row.yearEnd, form: row.form, seniorId: picFor(row) }));
    data.set("payload", JSON.stringify({ items, assignedStaffIds: data.getAll("assignedStaffIds").map(String), counts: anyAudit ? data.getAll("counts").map(String) : [] }));
    startTransition(() => {
      dispatch(data);
      setTicked(new Set());
      setOwn({});
    });
  }

  if (rows.length === 0) return state ? <FormMessage state={state} /> : <p className="text-sm text-navy/80">Nothing is waiting to be opened.</p>;

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 text-sm text-navy">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">Step 1. Tick the jobs you want to open.</p>
        <span className="flex gap-2">
          <button type="button" onClick={() => setTicked(new Set(rows.map((row) => row.key)))} className={secondaryButtonClass}>
            Tick all
          </button>
          <button type="button" onClick={() => setTicked(new Set())} className={secondaryButtonClass}>
            Untick all
          </button>
        </span>
      </div>

      <DataTable>
        <thead>
          <tr>
            <th className="w-8" />
            <th>Company</th>
            <th>Job</th>
            <th>Status</th>
            <th>Person in charge</th>
            {rows.some((row) => row.commercial) && <th>Sales and agreed fees</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const on = ticked.has(row.key);
            return (
              <tr key={row.key} className={on ? "!bg-gold/10" : ""}>
                <td>
                  <input type="checkbox" checked={on} onChange={() => toggle(row.key)} aria-label={`Tick ${row.client}, ${row.label}`} className="h-5 w-5" />
                </td>
                <td className="min-w-40">
                  {row.client}
                  {row.hint && <span className="mt-1 block text-xs text-navy/80">{row.hint}</span>}
                  {row.warning && <span className="mt-1 block text-xs font-semibold text-gold-ink">{row.warning}</span>}
                </td>
                <td className="min-w-36">
                  {row.label}
                  <span className="mt-1 block text-xs text-navy/80">{row.detail}</span>
                </td>
                <td className="whitespace-nowrap">
                  <StatusPill tone={row.tone}>{row.status}</StatusPill>
                </td>
                <td className="min-w-40">
                  {on ? (
                    <select aria-label={`Person in charge for ${row.client}`} value={picFor(row)} onChange={(event) => setOwn({ ...own, [row.key]: event.target.value })} className={inputClass}>
                      <option value="">Keep current person in charge</option>
                      {seniors.map((person) => (
                        <option key={person.id} value={person.id}>
                          {person.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className={row.seniorId ? "" : "text-navy/80"}>{nameOf(row.seniorId) || "Not assigned"}</span>
                  )}
                </td>
                {rows.some((entry) => entry.commercial) && (
                  <td className="min-w-48 text-xs">
                    {row.commercial ? (
                      <>
                        <div>Sales: {row.commercial.sales ?? "—"}</div>
                        <div>Audit: {row.commercial.audit ?? "—"}</div>
                        <div>Tax: {row.commercial.tax ?? "—"}</div>
                      </>
                    ) : null}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </DataTable>

      {chosen.length > 0 && (
        <div className="flex flex-col gap-4 rounded-lg border-2 border-gold bg-gold/10 p-4">
          <p className="font-semibold">
            Step 2. Who handles these {chosen.length} {chosen.length === 1 ? "job" : "jobs"}? <span className="font-normal text-navy/80">(You can change one row in the list above.)</span>
          </p>
          <label className={labelClass}>
            Person in charge for all of them
            <select
              value={all}
              onChange={(event) => {
                setAll(event.target.value);
                setOwn({});
              }}
              className={inputClass}
            >
              <option value="">Keep each company&apos;s own</option>
              {seniors.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.away ? `${person.name} — AWAY (${person.awayPeriod})` : person.name}
                </option>
              ))}
            </select>
          </label>
          <div className="flex flex-col gap-1">
            Assisting staff to add to every company (the ones a company already has stay)
            <StaffPicker name="assignedStaffIds" people={assignable} selected={[]} />
          </div>
          {anyAudit && counts.length > 0 && (
            <div className="flex flex-wrap items-center gap-4">
              <span className="font-semibold">Counts the audit jobs need</span>
              {counts.map((count) => (
                <label key={count.value} className="flex items-center gap-2">
                  <input type="checkbox" name="counts" value={count.value} />
                  {count.label}
                </label>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={pending} className={primaryButtonClass}>
              {pending ? "Opening…" : `Step 3. Open ${chosen.length} ${chosen.length === 1 ? "job" : "jobs"}`}
            </button>
            <span className="text-navy/80">Each company keeps its own job, timesheet and bill. A job that already exists is skipped.</span>
          </div>
        </div>
      )}
      <FormMessage state={state} />
    </form>
  );
}
