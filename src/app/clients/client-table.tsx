"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { StatusPill, primaryButtonClass, secondaryButtonClass, type Tone } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import { bulkAssignAction } from "@/app/clients/actions";

export type ClientRow = {
  id: string;
  name: string;
  startsLetter: string | null;
  entity: string;
  regNo: string | null;
  fye: string;
  // Hidden (null) from staff outside the client's team.
  audit: { label: string; tone: Tone; updated: string | null } | null;
  manager: string | null;
  partner: string | null;
  senior: string | null;
  services: string;
  payment: { label: string; tone: Tone } | null;
  status: { label: string; tone: Tone };
  // Whether the viewer may change this client, so it can be ticked for bulk assign.
  editable: boolean;
};

export type PersonChoice = { id: string; name: string };

const selectClass = "rounded-md border border-line bg-white px-3 py-2 text-sm text-navy";

export function ClientTable({
  rows,
  showPayment,
  managers,
  seniors,
  canChangeManager,
}: {
  rows: ClientRow[];
  showPayment: boolean;
  managers: PersonChoice[];
  seniors: PersonChoice[];
  canChangeManager: boolean;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [state, onSubmit, pending] = useFormAction(bulkAssignAction);
  const editableIds = useMemo(() => rows.filter((row) => row.editable).map((row) => row.id), [rows]);
  const canSelect = editableIds.length > 0;
  const allSelected = canSelect && editableIds.every((id) => selected.has(id));

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(editableIds));
  }

  return (
    <>
      <div className="max-h-[calc(100vh-22rem)] min-h-64 w-full overflow-auto rounded-lg border border-line bg-white [&_thead_th]:sticky [&_thead_th]:top-0 [&_thead_th]:z-10">
        <table className="data-table min-w-[76rem]">
          <thead>
            <tr>
              {canSelect && (
                <th className="w-10">
                  <input type="checkbox" aria-label="Select all clients" checked={allSelected} onChange={toggleAll} />
                </th>
              )}
              <th>Client</th>
              <th>Entity</th>
              <th>Reg. no.</th>
              <th>FYE</th>
              <th>Audit stage</th>
              <th>Manager / Partner</th>
              <th>PIC</th>
              <th>Services</th>
              {showPayment && <th>Payment</th>}
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} id={row.startsLetter ? `letter-${row.startsLetter === "#" ? "other" : row.startsLetter}` : undefined}>
                {canSelect && (
                  <td>
                    {row.editable && (
                      <input
                        type="checkbox"
                        aria-label={`Select ${row.name}`}
                        checked={selected.has(row.id)}
                        onChange={() => toggle(row.id)}
                      />
                    )}
                  </td>
                )}
                <td>
                  <Link href={`/clients/${row.id}`} className="font-medium underline">
                    {row.name}
                  </Link>
                </td>
                <td className="whitespace-nowrap">{row.entity}</td>
                <td className="whitespace-nowrap">{row.regNo ?? "—"}</td>
                <td className="whitespace-nowrap">{row.fye}</td>
                <td>
                  {row.audit ? (
                    <div className="flex flex-col items-start gap-1">
                      <StatusPill tone={row.audit.tone}>{row.audit.label}</StatusPill>
                      {row.audit.updated && <span className="text-xs text-navy/60">{row.audit.updated}</span>}
                    </div>
                  ) : (
                    "—"
                  )}
                </td>
                <td>
                  <div>{row.manager ?? "No Manager yet"}</div>
                  <div className="text-xs text-navy/60">{row.partner ?? "—"}</div>
                </td>
                <td className="whitespace-nowrap">{row.senior ?? "—"}</td>
                <td>{row.services || "—"}</td>
                {showPayment && (
                  <td>{row.payment ? <StatusPill tone={row.payment.tone}>{row.payment.label}</StatusPill> : "—"}</td>
                )}
                <td>
                  <StatusPill tone={row.status.tone}>{row.status.label}</StatusPill>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selected.size > 0 && (
        <form
          onSubmit={onSubmit}
          className="fixed bottom-4 left-1/2 z-20 flex w-[min(60rem,calc(100vw-2rem))] -translate-x-1/2 flex-wrap items-end gap-3 rounded-lg border border-navy bg-white p-4 shadow-lg"
        >
          {[...selected].map((id) => (
            <input key={id} type="hidden" name="clientIds" value={id} />
          ))}
          <p className="py-2 text-sm font-semibold text-navy">
            {selected.size} selected
          </p>
          <label className="flex flex-col gap-1 text-sm text-navy">
            PIC (Senior)
            <select name="seniorId" defaultValue="" className={selectClass}>
              <option value="">Leave as it is</option>
              <option value="none">No PIC</option>
              {seniors.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          </label>
          {canChangeManager && (
            <label className="flex flex-col gap-1 text-sm text-navy">
              Manager
              <select name="managerId" defaultValue="" className={selectClass}>
                <option value="">Leave as it is</option>
                {managers.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button type="submit" disabled={pending} className={primaryButtonClass}>
            {pending ? "Saving…" : "Assign"}
          </button>
          <button type="button" onClick={() => setSelected(new Set())} className={secondaryButtonClass}>
            Clear selection
          </button>
          {state && (
            <p role="status" className={`basis-full text-sm ${state.ok ? "text-cobalt" : "text-navy"}`}>
              {state.ok ? state.message : (state.error ?? "Could not assign.")}
            </p>
          )}
        </form>
      )}
    </>
  );
}
