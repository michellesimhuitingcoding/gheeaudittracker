"use client";

import { useState } from "react";
import { FieldError, FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";
import type { ManagerCard, TermRow } from "@/lib/clients/manager-card";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;
const show = (iso: string) => iso.split("-").reverse().join("/");

function AppointForm({ action, candidates, today }: { action: Action; candidates: { id: string; name: string }[]; today: string }) {
  const [state, onSubmit, pending] = useFormAction(action);
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3 rounded-md border border-line bg-alabaster p-3">
      <label className={labelClass}>
        Joint Manager
        <select name="staffId" required defaultValue="" className={`${inputClass} !w-56`}>
          <option value="" disabled>
            Choose a Manager
          </option>
          {candidates.map((person) => (
            <option key={person.id} value={person.id}>
              {person.name}
            </option>
          ))}
        </select>
        <FieldError state={state} name="staffId" />
      </label>
      <label className={labelClass}>
        Starts on
        <input type="date" name="startsOn" min={today} defaultValue={today} className={`${inputClass} !w-44`} />
        <FieldError state={state} name="startsOn" />
      </label>
      <label className={`${labelClass} min-w-56 flex-1`}>
        Reason
        <input name="reason" required minLength={3} maxLength={200} placeholder="For example: workload, cover for leave" className={inputClass} />
        <FieldError state={state} name="reason" />
      </label>
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "Saving…" : "Appoint"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}

function EndForm({ action, term, today }: { action: Action; term: TermRow; today: string }) {
  const [open, setOpen] = useState(false);
  const [state, onSubmit, pending] = useFormAction(action);
  const earliest = term.from > today ? term.from : today;
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={secondaryButtonClass}>
        {term.state === "later" ? "Withdraw…" : "End…"}
      </button>
    );
  }
  return (
    <form onSubmit={onSubmit} className="mt-2 flex flex-wrap items-end gap-3 rounded-md border border-line bg-alabaster p-3">
      <label className={labelClass}>
        Access stops on
        <input type="date" name="endsOn" min={earliest} defaultValue={earliest} className={`${inputClass} !w-44`} />
        <FieldError state={state} name="endsOn" />
      </label>
      <label className={`${labelClass} min-w-56 flex-1`}>
        Reason
        <input name="reason" required minLength={3} maxLength={200} className={inputClass} />
        <FieldError state={state} name="reason" />
      </label>
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "Saving…" : "Confirm"}
      </button>
      <button type="button" onClick={() => setOpen(false)} className={secondaryButtonClass}>
        Cancel
      </button>
      <FormMessage state={state} />
    </form>
  );
}

const stateText = { now: "Current", later: "Starts later", ended: "Ended" } as const;

export function ManagersCardBody({
  card,
  today,
  addAction,
  endActions,
}: {
  card: ManagerCard;
  today: string;
  addAction: Action;
  // One bound action per staff member, made by the page.
  endActions: Record<string, Action>;
}) {
  const live = card.terms.filter((term) => term.state !== "ended");
  const past = card.terms.filter((term) => term.state === "ended");
  return (
    <div className="flex flex-col gap-4 text-sm">
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex flex-col">
          <dt className="text-xs text-navy/80">Primary Manager</dt>
          <dd className="rounded-md bg-readonly px-2.5 py-1.5 text-navy">{card.primary ?? "—"}</dd>
        </div>
        {live.map((term) => (
          <div key={term.staffId} className="flex flex-col">
            <dt className="text-xs text-navy/80">Joint Manager</dt>
            <dd className="flex flex-col gap-1 rounded-md bg-readonly px-2.5 py-1.5 text-navy">
              <span>
                {term.name} · {term.state === "later" ? `starts ${show(term.from)}` : `since ${show(term.from)}`}
                {term.until ? ` · access stops ${show(term.until)}` : ""}
              </span>
              {card.canManage && !term.until && endActions[term.staffId] && <EndForm action={endActions[term.staffId]} term={term} today={today} />}
              {card.canManage && term.until && term.state === "now" && <span className="text-xs text-navy/80">Ending: no further change needed.</span>}
            </dd>
          </div>
        ))}
        {live.length === 0 && (
          <div className="flex flex-col">
            <dt className="text-xs text-navy/80">Joint Manager</dt>
            <dd className="rounded-md bg-readonly px-2.5 py-1.5 text-navy">None</dd>
          </div>
        )}
      </dl>
      <p className="text-xs text-navy/80">
        A joint Manager works on this company’s jobs like the primary Manager. They cannot change the client’s identity, owner, payment status or rates.
        To change the primary Manager, use the client details form below.
      </p>
      {card.canManage && card.openPlaces > 0 && card.candidates.length > 0 && <AppointForm action={addAction} candidates={card.candidates} today={today} />}
      {card.canManage && card.openPlaces === 0 && <p className="text-xs text-navy/80">The limit of three Managers (one primary, two joint) is reached. End a joint Manager to appoint another.</p>}

      <details>
        <summary className="cursor-pointer text-sm font-semibold text-cobalt">Manager history</summary>
        <div className="mt-3 flex flex-col gap-4 overflow-x-auto">
          <table className="w-full min-w-[32rem] text-left text-sm">
            <thead>
              <tr className="text-xs text-navy/80">
                <th className="pr-3">Joint Manager</th>
                <th className="pr-3">From</th>
                <th className="pr-3">Access stops</th>
                <th className="pr-3">Status</th>
                {card.canManage && <th className="pr-3">Reason</th>}
                {card.canManage && <th>By</th>}
              </tr>
            </thead>
            <tbody>
              {[...live, ...past].length === 0 && (
                <tr>
                  <td colSpan={card.canManage ? 6 : 4} className="py-1 text-navy/80">
                    No joint Manager has been appointed.
                  </td>
                </tr>
              )}
              {[...live, ...past].map((term, index) => (
                <tr key={`${term.staffId}-${term.from}-${index}`} className="border-t border-line align-top">
                  <td className="py-1 pr-3">{term.name}</td>
                  <td className="py-1 pr-3 whitespace-nowrap">{show(term.from)}</td>
                  <td className="py-1 pr-3 whitespace-nowrap">{term.until && !term.withdrawn ? show(term.until) : "—"}</td>
                  <td className="py-1 pr-3">{term.withdrawn ? "Withdrawn" : stateText[term.state]}</td>
                  {card.canManage && (
                    <td className="py-1 pr-3">
                      {term.reason}
                      {term.endReason ? ` → ${term.endReason}` : ""}
                    </td>
                  )}
                  {card.canManage && <td className="py-1">{[term.addedBy, term.endedBy].filter(Boolean).join(" / ") || "—"}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead>
              <tr className="text-xs text-navy/80">
                <th className="pr-3">Primary Manager changed on</th>
                <th className="pr-3">Previous Manager</th>
                <th className="pr-3">New Manager</th>
                {card.canManage && <th className="pr-3">Reason</th>}
                {card.canManage && <th className="pr-3">Made by</th>}
                {card.canManage && <th>Team at the time</th>}
              </tr>
            </thead>
            <tbody>
              {card.primaryChanges.length === 0 && (
                <tr>
                  <td colSpan={card.canManage ? 6 : 3} className="py-1 text-navy/80">
                    No change of primary Manager recorded.
                  </td>
                </tr>
              )}
              {card.primaryChanges.map((row, index) => (
                <tr key={index} className="border-t border-line align-top">
                  <td className="py-1 pr-3 whitespace-nowrap">{show(row.at)}</td>
                  <td className="py-1 pr-3">{row.from ?? "—"}</td>
                  <td className="py-1 pr-3">{row.to ?? "—"}</td>
                  {card.canManage && <td className="py-1 pr-3">{row.recorded ? row.reason : <span className="text-navy/80">Not recorded (made before reasons were kept)</span>}</td>}
                  {card.canManage && <td className="py-1 pr-3">{row.by ?? "—"}</td>}
                  {card.canManage && (
                    <td className="py-1 text-xs">
                      {row.team ? (
                        <>
                          PIC: {row.team.personInCharge ?? "—"}
                          <br />
                          Assisting: {row.team.assignedStaff.join(", ") || "—"}
                          <br />
                          Joint: {row.team.jointManagers.join(", ") || "—"}
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
