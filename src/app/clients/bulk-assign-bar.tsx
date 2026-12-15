"use client";

import { bulkAssignAction } from "@/app/clients/actions";
import { primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";

export type PersonChoice = { id: string; name: string };

const selectClass = "rounded-md border border-line bg-white px-3 py-2 text-sm text-navy";

// Floating bar to set the PIC (Senior) and, for those allowed, the Manager on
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
  return (
    <form
      onSubmit={onSubmit}
      className="fixed bottom-4 left-1/2 z-20 flex w-[min(60rem,calc(100vw-2rem))] -translate-x-1/2 flex-wrap items-end gap-3 rounded-lg border border-navy bg-white p-4 shadow-lg"
    >
      {clientIds.map((id) => (
        <input key={id} type="hidden" name="clientIds" value={id} />
      ))}
      <p className="py-2 text-sm font-semibold text-navy">
        {clientIds.length} {clientIds.length === 1 ? "client" : "clients"} selected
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
      <button type="button" onClick={onClear} className={secondaryButtonClass}>
        Clear selection
      </button>
      {state && (
        <p role="status" className={`basis-full text-sm ${state.ok ? "text-cobalt" : "text-navy"}`}>
          {state.ok ? state.message : (state.error ?? "Could not assign.")}
        </p>
      )}
    </form>
  );
}
