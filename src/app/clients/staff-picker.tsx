"use client";

import { useState } from "react";
import { inputClass, StatusPill } from "@/components/ui";
import type { PersonOption } from "@/lib/clients/queries";
import { PICKER_GROUPS, pickerGroups } from "@/lib/clients/staff-picker";
import { ROLE_LABELS } from "@/lib/roles";

// Dropdown options flag people who are away today.
export const optionLabel = (person: PersonOption) =>
  person.away ? `${person.name} — AWAY (${person.awayPeriod})` : person.name;

const TABS = [{ key: "all", label: "All" }, ...PICKER_GROUPS];

// A searchable, grouped multi-select. The chosen ids are submitted with the
// surrounding form under `name`.
export function StaffPicker({ name, people, selected }: { name: string; people: PersonOption[]; selected: string[] }) {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set(selected));
  const [tab, setTab] = useState("all");
  const [search, setSearch] = useState("");
  const groups = pickerGroups(people, tab, search);
  const pills = people.filter((person) => chosen.has(person.id)).sort((a, b) => a.name.localeCompare(b.name));

  function toggle(id: string) {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
  }

  return (
    <div className="flex flex-col gap-3 rounded-md border border-line bg-white p-3 font-normal focus-within:border-cobalt focus-within:ring-2 focus-within:ring-cobalt/30">
      {pills.map((person) => (
        <input key={person.id} type="hidden" name={name} value={person.id} />
      ))}

      <ul aria-label="Assigned" className="flex flex-wrap gap-2">
        {pills.map((person) => (
          <li key={person.id}>
            <button
              type="button"
              onClick={() => toggle(person.id)}
              aria-label={`Remove ${person.name}`}
              className="inline-flex items-center gap-2 rounded-full border border-cobalt/30 bg-cobalt/10 px-3 py-1 text-xs font-semibold text-cobalt"
            >
              {person.name} · {ROLE_LABELS[person.role]}
              <span aria-hidden>×</span>
            </button>
          </li>
        ))}
        {pills.length === 0 && <li className="text-sm text-navy/60">No one assigned yet.</li>}
      </ul>

      <input
        type="search"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        // Enter here must not save the whole client form.
        onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
        placeholder="Search staff"
        aria-label="Search staff to assign"
        className={inputClass}
      />

      <div role="group" aria-label="Grade" className="flex flex-wrap gap-1.5">
        {TABS.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            aria-pressed={tab === key}
            onClick={() => setTab(key)}
            className={`rounded-full border px-2.5 py-1 text-xs ${
              tab === key ? "border-cobalt bg-cobalt text-white" : "border-line bg-white text-navy"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="max-h-56 overflow-y-auto rounded-md border border-line">
        {groups.length === 0 && <p className="px-3 py-2 text-navy/60">No staff match.</p>}
        {groups.map((group) => (
          <div key={group.key}>
            <p className="sticky top-0 border-b border-line bg-alabaster px-3 py-1 text-xs font-semibold uppercase tracking-wider text-navy/70">
              {group.label}
            </p>
            <ul>
              {group.members.map((person) => (
                <li key={person.id}>
                  <label className="flex cursor-pointer flex-wrap items-center gap-2 px-3 py-1.5 hover:bg-alabaster">
                    <input type="checkbox" checked={chosen.has(person.id)} onChange={() => toggle(person.id)} />
                    {person.name}
                    {person.away && (
                      <StatusPill tone="gold" wrap>
                        AWAY ({person.awayPeriod})
                      </StatusPill>
                    )}
                    {!person.away && person.awayPeriod && (
                      <span className="text-xs text-navy/60">Away {person.awayPeriod}</span>
                    )}
                  </label>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
