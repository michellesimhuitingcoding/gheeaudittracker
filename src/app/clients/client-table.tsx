"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { BulkAssignBar, type PersonChoice } from "@/app/clients/bulk-assign-bar";
import { ClosureBadge } from "@/components/closure-badge";
import { StatusPill, type Tone } from "@/components/ui";
import type { ClosureStage, ClosureType } from "@/generated/prisma/enums";

export type ClientRow = {
  id: string;
  name: string;
  startsLetter: string | null;
  // Strike off or winding up, if the client has a case.
  closure: { type: ClosureType; stage: ClosureStage } | null;
  backlog: number[];
  // Opens the progress drawer over the list.
  drawerHref: string;
  entity: string;
  regNo: string | null;
  fye: string;
  // Hidden (null) from staff outside the client's team.
  audit: { label: string; tone: Tone; updated: string | null } | null;
  // Audit is for Sdn Bhd clients with the Audit service; the others show tax only.
  auditApplies: boolean;
  // The open tax job due soonest, with a total of the others.
  tax: { name: string; due: Date | null; text: string; tone: Tone; more: number; stage: string } | null;
  manager: string | null;
  partner: string | null;
  senior: string | null;
  // The Juniors and others assigned alongside the Senior.
  assigned: string[];
  services: string;
  payment: { label: string; tone: Tone } | null;
  status: { label: string; tone: Tone };
  dormant: boolean;
  // Whether the viewer may change this client, so it can be ticked for bulk assign.
  editable: boolean;
};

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
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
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
              <th>Next tax due</th>
              <th>Manager / Partner</th>
              <th>PIC</th>
              <th>Services</th>
              {showPayment && <th>Payment</th>}
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.id}
                onClick={(event) => {
                  if (!(event.target as HTMLElement).closest("a, input, button")) router.push(row.drawerHref);
                }}
                className={`cursor-pointer ${row.closure ? "!bg-line text-navy/60" : row.dormant ? "!bg-navy/15" : ""}`}
                id={row.startsLetter ? `letter-${row.startsLetter === "#" ? "other" : row.startsLetter}` : undefined}>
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
                  <Link href={row.drawerHref} className="font-medium underline">
                    {row.name}
                  </Link>{" "}
                  <ClosureBadge closure={row.closure} />
                  {row.backlog.length > 0 && (
                    <span className="mt-1 block text-xs font-semibold text-gold-ink">BACKLOG · FY {row.backlog.join(", ")}</span>
                  )}
                </td>
                <td className="whitespace-nowrap">{row.entity}</td>
                <td className="whitespace-nowrap">{row.regNo ?? "—"}</td>
                <td className="whitespace-nowrap">{row.fye}</td>
                <td>
                  {!row.auditApplies ? (
                    <span className="text-xs text-navy/60">Tax only</span>
                  ) : row.audit ? (
                    <div className="flex flex-col items-start gap-1">
                      <StatusPill tone={row.audit.tone}>{row.audit.label}</StatusPill>
                      {row.audit.updated && <span className="text-xs text-navy/60">{row.audit.updated}</span>}
                    </div>
                  ) : (
                    "—"
                  )}
                </td>
                <td>
                  {row.tax ? (
                    <div className="flex flex-col items-start gap-1">
                      <span>
                        {row.tax.name}
                        {row.tax.more > 0 && <span className="text-xs text-navy/60"> +{row.tax.more} more</span>}
                      </span>
                      <span className="text-xs text-navy/60">{row.tax.stage}</span>
                      <StatusPill tone={row.tax.tone}>{row.tax.text}</StatusPill>
                    </div>
                  ) : (
                    "—"
                  )}
                </td>
                <td>
                  <div>{row.manager ?? "No Manager yet"}</div>
                  <div className="text-xs text-navy/60">{row.partner ?? "—"}</div>
                </td>
                <td className="whitespace-nowrap">
                  <div>{row.senior ?? "—"}</div>
                  {row.assigned.map((name) => (
                    <div key={name} className="text-xs text-navy/60">
                      {name}
                    </div>
                  ))}
                </td>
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
        <BulkAssignBar
          clientIds={[...selected]}
          managers={managers}
          seniors={seniors}
          canChangeManager={canChangeManager}
          onClear={() => setSelected(new Set())}
        />
      )}
    </>
  );
}
