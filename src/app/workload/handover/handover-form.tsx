"use client";

import { useState } from "react";
import Link from "next/link";
import { FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { PersonOption } from "@/lib/clients/queries";
import type { FormState } from "@/lib/form-state";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;
export type HandoverRow = {
  clientId: string;
  name: string;
  standingRole: "PIC" | "ASSISTANT" | null;
  jobs: { periodId: string; periodEnd: string; label: string; stage: string }[];
  plans: { id: string; periodEnd: string; status: "DRAFT" | "READY"; as: "PIC" | "ASSISTANT" }[];
  mine: boolean;
};
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

// The Manager ticks exactly what moves: the standing team, individual unfinished jobs, individual future plans. Nothing is chosen for them.
export function HandoverForm({ action, rows, people, leaverName }: { action: Action; rows: HandoverRow[]; people: PersonOption[]; leaverName: string }) {
  const [state, onSubmit, pending] = useFormAction(action);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const toggle = (key: string, on: boolean) => setPicked((p) => { const n = new Set(p); if (on) n.add(key); else n.delete(key); return n; });
  const mine = rows.filter((r) => r.mine);
  const allKeys = mine.flatMap((r) => [...(r.standingRole ? [`s|${r.clientId}`] : []), ...r.jobs.map((j) => `p|${r.clientId}|${j.periodId}`), ...r.plans.map((pl) => `l|${r.clientId}|${pl.id}`)]);
  const box = (key: string, name: string, value: string, label: string, disabled: boolean) => (
    <label key={key} className="flex items-start gap-2 text-navy">
      <input type="checkbox" name={name} value={value} disabled={disabled} checked={picked.has(key)} onChange={(e) => toggle(key, e.target.checked)} className="mt-1" aria-label={label} />
      <span>{label}</span>
    </label>
  );
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-white">
        {rows.map((row) => (
          <li key={row.clientId} className="flex flex-col gap-1 px-4 py-3 text-sm">
            <Link href={`/clients/${row.clientId}`} className="font-medium text-cobalt hover:underline">{row.name}</Link>
            {!row.mine && <span className="text-xs text-navy/80">View only: not your company</span>}
            <div className="flex flex-col gap-1 pl-1">
              {row.standingRole && box(`s|${row.clientId}`, "standing", row.clientId, `Standing team (future work): ${leaverName} is ${row.standingRole === "PIC" ? "the person in charge" : "assisting"}`, !row.mine)}
              {row.jobs.map((j) => box(`p|${row.clientId}|${j.periodId}`, "periods", `${row.clientId}|${j.periodId}`, `Unfinished ${j.label}, year end ${dmy(j.periodEnd)} (${j.stage})`, !row.mine))}
              {row.plans.map((pl) => box(`l|${row.clientId}|${pl.id}`, "plans", `${row.clientId}|${pl.id}`, `Future plan for year end ${dmy(pl.periodEnd)} (${pl.status === "DRAFT" ? "draft" : "ready"}): ${leaverName} is ${pl.as === "PIC" ? "the person in charge" : "assisting"}`, !row.mine))}
            </div>
          </li>
        ))}
        {rows.length === 0 && <li className="px-4 py-3 text-sm text-navy/80">Nothing to move.</li>}
      </ul>
      {mine.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <button type="button" onClick={() => setPicked(new Set(allKeys))} className="text-cobalt underline">Tick everything of mine ({allKeys.length})</button>
            <button type="button" onClick={() => setPicked(new Set())} className="text-cobalt underline">Clear</button>
            <span className="text-navy/80">{picked.size} ticked</span>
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
          <p className="text-xs text-navy/80">Only what is ticked moves. Unticked jobs and plans stay with the people recorded for them and stay visible here.</p>
          <div>
            <button type="submit" disabled={pending || picked.size === 0} className={primaryButtonClass}>{pending ? "Moving…" : `Move ${picked.size} ticked`}</button>
          </div>
        </>
      )}
      <FormMessage state={state} />
    </form>
  );
}
