"use client";

import { useState } from "react";
import { FormMessage } from "@/components/form-message";
import { bulkAssignAction } from "@/app/clients/actions";
import { primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";

export type PersonChoice = { id: string; name: string };

const selectClass = "rounded-md border border-line bg-white px-3 py-2 text-sm text-navy";

// Floating bar to set the PIC and, for those allowed, the Manager on
// every selected client. Shared by the clients list and the jobs board.
export function BulkAssignBar({
  clientIds,
  managers,
  seniors,
  canChangeManager,
  onClear,
}: {
  clientIds: string[];
  managers: PersonChoice[];
  seniors: PersonChoice[];
  canChangeManager: boolean;
  onClear: () => void;
}) {
  const [state, onSubmit, pending] = useFormAction(bulkAssignAction);
  const [newManager, setNewManager] = useState(false);
  return (
    <form
      onSubmit={onSubmit}
      className="fixed bottom-4 left-1/2 z-20 flex w-[min(60rem,calc(100vw-2rem))] -translate-x-1/2 md:left-[calc(50%+7.5rem)] md:w-[min(60rem,calc(100vw-17rem))] flex-wrap items-end gap-3 rounded-lg border border-navy bg-white p-4 shadow-lg"
    >
      {clientIds.map((id) => (
        <input key={id} type="hidden" name="clientIds" value={id} />
      ))}
      <p className="py-2 text-sm font-semibold text-navy">
        {clientIds.length} {clientIds.length === 1 ? "client" : "clients"} selected
      </p>
      <label className="flex flex-col gap-1 text-sm text-navy">
        PIC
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
          <select name="managerId" defaultValue="" onChange={(event) => setNewManager(event.target.value !== "")} className={selectClass}>
            <option value="">Leave as it is</option>
            {managers.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {canChangeManager && newManager && (
        <label className="flex min-w-60 flex-1 flex-col gap-1 text-sm text-navy">
          Reason for the new Manager (required)
          <input name="managerChangeReason" required minLength={3} maxLength={200} className={selectClass} />
        </label>
      )}
      <label className="flex basis-full items-center gap-2 text-sm text-navy">
        <input type="checkbox" name="moveOlderJobs" />
        Older unfinished jobs move to the new people too (leave unticked to let the people on them finish them)
      </label>
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "Saving…" : "Assign"}
      </button>
      <button type="button" onClick={onClear} className={secondaryButtonClass}>
        Clear selection
      </button>
      <div className="basis-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}
