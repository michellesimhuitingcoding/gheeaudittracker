"use client";

import { useState } from "react";
import { inputClass, labelClass } from "@/components/ui";
import type { PersonOption } from "@/lib/clients/queries";
import { StaffPicker } from "../clients/staff-picker";

// `assistOnly` is for the person in charge, who may add assisting staff but not change who is in charge.
export type TeamChoice = { seniors: PersonOption[]; assignable: PersonOption[]; seniorId: string | null; assignedStaffIds: string[]; assistOnly?: boolean };

// Who does the work, on the form that opens a job. Starts open while nobody is in charge.
export function TeamFields({ team, open = false }: { team: TeamChoice; open?: boolean }) {
  const [pic, setPic] = useState(team.seniorId ?? "");
  const named = [...team.seniors, ...team.assignable].filter((person) => person.id === team.seniorId || team.assignedStaffIds.includes(person.id));
  const names = [...new Set(named.map((person) => person.name))].join(", ");
  return (
    <details open={open || !team.seniorId} className="w-full rounded-md border border-line bg-alabaster p-3">
      <summary className="cursor-pointer text-sm font-semibold text-navy">Who handles it: {names || "nobody yet"}</summary>
      <div className="mt-3 flex flex-col gap-3">
        {team.assistOnly ? (
          <input type="hidden" name="seniorId" value={team.seniorId ?? ""} />
        ) : (
          <label className={labelClass}>
            Person in charge
            <select name="seniorId" value={pic} onChange={(event) => setPic(event.target.value)} className={inputClass}>
            <option value="">Not assigned</option>
            {team.seniors.map((person) => (
              <option key={person.id} value={person.id}>
                {person.away ? `${person.name} — AWAY (${person.awayPeriod})` : person.name}
              </option>
            ))}
          </select>
          </label>
        )}
        <div className="flex flex-col gap-1 text-sm text-navy">
          {team.assistOnly ? "Add assisting staff. The Manager is told." : "Assisting staff"}
          <StaffPicker name="assignedStaffIds" people={team.assignable} selected={team.assignedStaffIds} exclude={pic} />
        </div>
      </div>
    </details>
  );
}
