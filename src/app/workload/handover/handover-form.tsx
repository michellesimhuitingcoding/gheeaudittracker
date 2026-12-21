"use client";

import { useState } from "react";
import Link from "next/link";
import { FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { PersonOption } from "@/lib/clients/queries";
import type { FormState } from "@/lib/form-state";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;
export type HandoverRow = { clientId: string; name: string; standingRole: "PIC" | "ASSISTANT" | null; jobs: { periodEnd: string; label: string; stage: string }[]; mine: boolean };
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

// The Manager ticks the companies, chooses the replacement, sees what will move, and confirms. Nothing is chosen for them.
export function HandoverForm({ action, rows, people, leaverName }: { action: Action; rows: HandoverRow[]; people: PersonOption[]; leaverName: string }) {
  const [state, onSubmit, pending] = useFormAction(action);
  const [picked, setPicked] = useState<string[]>([]);
  const mine = rows.filter((r) => r.mine && r.standingRole);
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-white">
        {rows.map((row) => (
          <li key={row.clientId} className="flex flex-col gap-1 px-4 py-3 text-sm">
            <label className="flex items-start gap-3 text-navy">
              {row.mine && row.standingRole ? (
                <input type="checkbox" name="clientIds" value={row.clientId} checked={picked.includes(row.clientId)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, row.clientId] : p.filter((id) => id !== row.clientId)))} className="mt-1" aria-label={`Move ${row.name}`} />
              ) : (
                <span className="mt-1 w-4" aria-hidden />
              )}
              <span className="flex flex-col gap-0.5">
                <Link href={`/clients/${row.clientId}`} className="font-medium text-cobalt hover:underline">{row.name}</Link>
                <span className="text-navy/80">
                  {row.standingRole === "PIC" ? `${leaverName} is the person in charge` : row.standingRole === "ASSISTANT" ? `${leaverName} is assisting` : `${leaverName} is only on older unfinished work (the standing team is someone else)`}
                  {!row.mine && " · view only: not your company"}
                </span>
                {row.jobs.length > 0 && (
                  <span className="text-xs text-navy/80">
                    Unfinished: {row.jobs.map((j) => `${j.label} year end ${dmy(j.periodEnd)} (${j.stage})`).join("; ")}
                  </span>
                )}
              </span>
            </label>
          </li>
        ))}
        {rows.length === 0 && <li className="px-4 py-3 text-sm text-navy/80">No companies to move.</li>}
      </ul>
      {mine.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <button type="button" onClick={() => setPicked(mine.map((r) => r.clientId))} className="text-cobalt underline">Select all mine ({mine.length})</button>
            <button type="button" onClick={() => setPicked([])} className="text-cobalt underline">Clear</button>
            <span className="text-navy/80">{picked.length} selected</span>
          </div>
          <label className={labelClass}>
            Replacement (you choose; the system never does)
            <select name="replacementId" required defaultValue="" className={inputClass + " !w-72"}>
              <option value="" disabled>Choose a person</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>{p.name}{p.away ? ` (away ${p.awayPeriod ?? ""})` : ""}</option>
              ))}
            </select>
          </label>
          <label className="flex items-start gap-2 text-sm text-navy">
            <input type="checkbox" name="moveOlderJobs" className="mt-1" />
            <span>Also move their older unfinished jobs to the replacement (a deliberate handover). Left unticked, the people recorded on those jobs keep working them.</span>
          </label>
          <div>
            <button type="submit" disabled={pending || picked.length === 0} className={primaryButtonClass}>{pending ? "Moving…" : `Move ${picked.length} selected`}</button>
          </div>
        </>
      )}
      <FormMessage state={state} />
    </form>
  );
}
