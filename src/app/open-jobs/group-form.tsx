"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import { FormMessage } from "@/components/form-message";
import { DataTable, inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import type { PersonOption } from "@/lib/clients/queries";
import type { FormState } from "@/lib/form-state";
import { StaffPicker } from "../clients/staff-picker";

export type GroupRow = { key: string; clientId: string; client: string; year: number; form: string | null; label: string; seniorId: string };
type Count = { value: string; label: string };

// The people for a group of jobs are set once here; the ticks sit in the list above (they belong to the same form).
export const GROUP_FORM_ID = "group-form";

export function GroupOpenForm({
  action,
  rows,
  seniors,
  assignable,
  counts,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  rows: GroupRow[];
  seniors: PersonOption[];
  assignable: PersonOption[];
  counts: Count[];
}) {
  const [state, dispatch, pending] = useActionState(action, null);
  const [picked, setPicked] = useState<GroupRow[] | null>(null);
  const [pic, setPic] = useState("");
  const [rowPics, setRowPics] = useState<Record<string, string>>({});
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const nameOf = (id: string) => seniors.find((person) => person.id === id)?.name ?? "";

  const ticked = (form: HTMLFormElement) => new FormData(form).getAll("pick").flatMap((key) => byKey.get(String(key)) ?? []);
  const setAll = (on: boolean) => document.querySelectorAll<HTMLInputElement>(`input[name="pick"][form="${GROUP_FORM_ID}"]`).forEach((box) => (box.checked = on));
  // A row's own choice, then the person chosen for the group, then the company's own.
  const picFor = (row: GroupRow) => rowPics[row.key] ?? (pic || row.seniorId);

  function preview(event: FormEvent<HTMLButtonElement>) {
    const chosen = ticked(event.currentTarget.form as HTMLFormElement);
    setPicked(chosen);
    setRowPics({});
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const chosen = picked ?? ticked(form);
    const items = chosen.map((row) => ({ clientId: row.clientId, year: row.year, form: row.form, seniorId: picFor(row) }));
    data.set("payload", JSON.stringify({ items, assignedStaffIds: data.getAll("assignedStaffIds").map(String), counts: data.getAll("counts").map(String) }));
    startTransition(() => dispatch(data));
  }

  // Once everything is opened the list is empty, but what happened is still shown.
  if (rows.length === 0) return state ? <FormMessage state={state} /> : null;

  return (
    <form id={GROUP_FORM_ID} onSubmit={submit} className="flex flex-col gap-4 rounded-lg border border-line bg-white p-4 text-sm text-navy">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-bold">Open several together</h3>
        <span className="flex gap-2">
          <button type="button" onClick={() => setAll(true)} className={secondaryButtonClass}>
            Tick all listed
          </button>
          <button type="button" onClick={() => setAll(false)} className={secondaryButtonClass}>
            Untick all
          </button>
        </span>
      </div>
      <p className="text-navy/75">Tick the jobs in the list, choose who handles them once, then preview. Each company keeps its own job, timesheet and bill.</p>
      <label className={labelClass}>
        Person in charge for all (leave blank to keep each company&apos;s own)
        <select value={pic} onChange={(event) => setPic(event.target.value)} className={inputClass}>
          <option value="">Keep each company&apos;s own</option>
          {seniors.map((person) => (
            <option key={person.id} value={person.id}>
              {person.away ? `${person.name} — AWAY (${person.awayPeriod})` : person.name}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-col gap-1">
        Add assisting staff to every company (those it has already stay)
        <StaffPicker name="assignedStaffIds" people={assignable} selected={[]} />
      </div>
      {counts.length > 0 && (
        <div className="flex flex-wrap items-center gap-4">
          <span className="font-semibold">Counts for the audit jobs</span>
          {counts.map((count) => (
            <label key={count.value} className="flex items-center gap-2">
              <input type="checkbox" name="counts" value={count.value} />
              {count.label}
            </label>
          ))}
        </div>
      )}
      <div>
        <button type="button" onClick={preview} className={secondaryButtonClass}>
          Preview
        </button>
      </div>

      {picked && (
        <div className="flex flex-col gap-3">
          {picked.length === 0 ? (
            <p className="font-semibold">Nothing is ticked yet.</p>
          ) : (
            <DataTable>
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Job</th>
                  <th>Person in charge</th>
                </tr>
              </thead>
              <tbody>
                {picked.map((row) => (
                  <tr key={row.key}>
                    <td>{row.client}</td>
                    <td>{row.label}</td>
                    <td>
                      <select aria-label={`Person in charge for ${row.client}`} value={picFor(row)} onChange={(event) => setRowPics({ ...rowPics, [row.key]: event.target.value })} className={inputClass}>
                        <option value="">{pic || row.seniorId ? "Keep as is" : "Not assigned"}</option>
                        {seniors.map((person) => (
                          <option key={person.id} value={person.id}>
                            {person.name}
                          </option>
                        ))}
                      </select>
                      {!picFor(row) && <span className="mt-1 block text-xs font-semibold text-gold-ink">No person in charge yet</span>}
                      {picFor(row) && picFor(row) !== row.seniorId && <span className="mt-1 block text-xs text-navy/70">Will be {nameOf(picFor(row))}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          )}
          <div>
            <button type="submit" disabled={pending || picked.length === 0} className={primaryButtonClass}>
              {pending ? "Opening…" : `Open ${picked.length} ${picked.length === 1 ? "job" : "jobs"}`}
            </button>
          </div>
        </div>
      )}
      <FormMessage state={state} />
    </form>
  );
}
