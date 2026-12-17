"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { AvailabilityBadge } from "@/components/availability-badge";
import { DataTable, inputClass, secondaryButtonClass, StatusPill } from "@/components/ui";
import type { Role } from "@/generated/prisma/enums";
import type { Availability } from "@/lib/away/status";
import { FILTERS, type FilterKey, groupStaff } from "@/lib/staff-directory/directory";
import { AwayDialog, type AwayTarget } from "./away-dialog";

export type StaffRow = {
  id: string;
  staffId: string;
  name: string;
  email: string;
  extension: string | null;
  role: Role;
  roleLabel: string;
  active: boolean;
  leaving: string | null;
  availability: Availability;
  away: AwayTarget;
};

type RowOptions = { canOpen: boolean; onSetAway?: (target: AwayTarget) => void };

export function StaffTable({ rows, canOpen, onSetAway }: { rows: StaffRow[] } & RowOptions) {
  return (
    // Fixed widths so the columns line up from one group to the next.
    <DataTable className="[&>table]:min-w-[66rem] [&>table]:table-fixed">
      <colgroup>
        <col className="w-20" />
        <col className="w-36" />
        <col className="w-52" />
        <col className="w-44" />
        <col className="w-20" />
        <col />
        {onSetAway && <col className="w-32" />}
      </colgroup>
      <thead>
        <tr>
          <th>Staff ID</th>
          <th>Name</th>
          <th>Email</th>
          <th>Role</th>
          <th>Ext.</th>
          <th>Status</th>
          {onSetAway && <th>Action</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id}>
            <td>{row.staffId}</td>
            <td>
              {canOpen ? (
                <Link href={`/staff/${row.id}`} className="underline">
                  {row.name}
                </Link>
              ) : (
                row.name
              )}
            </td>
            <td className="break-words">{row.email}</td>
            <td>{row.roleLabel}</td>
            <td>{row.extension ?? "—"}</td>
            <td>
              <span className="flex flex-wrap items-start gap-2">
                {row.active ? <AvailabilityBadge {...row.availability} /> : <StatusPill tone="muted">Inactive</StatusPill>}
                {row.leaving && <StatusPill tone="gold">Leaving {row.leaving}</StatusPill>}
              </span>
            </td>
            {onSetAway && (
              <td>
                {row.active && (
                  <button type="button" onClick={() => onSetAway(row.away)} className={`whitespace-nowrap ${secondaryButtonClass}`}>
                    Set Away
                  </button>
                )}
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

export function StaffDirectory({ rows, canOpen, canSetAway }: { rows: StaffRow[]; canOpen: boolean; canSetAway: boolean }) {
  const [filter, setFilter] = useState<FilterKey>("ALL");
  const [search, setSearch] = useState("");
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [target, setTarget] = useState<AwayTarget | null>(null);
  const close = useCallback(() => setTarget(null), []);
  const groups = groupStaff(rows, filter, search);

  function toggle(key: string) {
    const next = new Set(closed);
    if (!next.delete(key)) next.add(key);
    setClosed(next);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Grade" className="flex flex-wrap gap-2">
          {FILTERS.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
              className={`rounded-full border px-3 py-1.5 text-sm ${
                filter === key ? "border-cobalt bg-cobalt text-white" : "border-line bg-white text-navy"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search name, email or staff ID"
          aria-label="Search staff"
          className={`${inputClass} sm:ml-auto sm:max-w-xs`}
        />
      </div>

      {groups.length === 0 && <p className="text-sm text-navy/70">No staff match.</p>}
      {groups.map((group) => {
        const open = !closed.has(group.key);
        return (
          <section key={group.key} className="flex flex-col gap-2">
            <h2>
              <button
                type="button"
                aria-expanded={open}
                onClick={() => toggle(group.key)}
                className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-navy"
              >
                <span aria-hidden className="w-3 text-gold-ink">
                  {open ? "▾" : "▸"}
                </span>
                {group.label}
                <span className="font-normal text-navy/60">({group.members.length})</span>
              </button>
            </h2>
            {open && <StaffTable rows={group.members} canOpen={canOpen} onSetAway={canSetAway ? setTarget : undefined} />}
          </section>
        );
      })}

      {target && <AwayDialog key={target.id} target={target} onClose={close} />}
    </div>
  );
}
