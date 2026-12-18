"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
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
  // Who brought the client in. Everyone sees it, secretarial staff included.
  sourcedBy: string;
  // The Juniors and others assigned alongside the Senior.
  assigned: string[];
  services: string;
  payment: { label: string; tone: Tone } | null;
  status: { label: string; tone: Tone };
  dormant: boolean;
};

export function ClientTable({ rows, showPayment, limited = false }: { rows: ClientRow[]; showPayment: boolean; limited?: boolean }) {
  const router = useRouter();

  return (
      // No fixed width: the columns share the page, so there is no sideways scroll. Headings wrap and the padding is tighter.
      <div className="max-h-[calc(100vh-22rem)] min-h-64 w-full overflow-y-auto overflow-x-auto rounded-lg border border-line bg-white [&_td]:!px-1.5 [&_td]:!py-2 [&_thead_th]:sticky [&_thead_th]:top-0 [&_thead_th]:z-10 [&_thead_th]:!whitespace-normal [&_thead_th]:!px-1.5 [&_thead_th]:!py-2">
        <table className="data-table text-[0.8rem]">
          <thead>
            <tr>
              <th>Client</th>
              <th>Entity / year end</th>
              {!limited && (
                <>
                  <th>Audit stage</th>
                  <th>Next tax due</th>
                  <th>Manager / Partner</th>
                  <th>PIC</th>
                </>
              )}
              {limited && <th>Sourced by</th>}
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
                className={`cursor-pointer ${row.closure ? "!bg-line text-navy/80" : row.dormant ? "!bg-navy/15" : ""}`}
                id={row.startsLetter ? `letter-${row.startsLetter === "#" ? "other" : row.startsLetter}` : undefined}>
                <td>
                  <Link href={row.drawerHref} className="font-medium underline">
                    {row.name}
                  </Link>
                  <span className="block text-xs text-navy/80">{row.regNo ?? "—"}</span>
                  {row.backlog.length > 0 && (
                    <span className="mt-1 block text-xs font-semibold text-gold-ink">BACKLOG · FY {row.backlog.join(", ")}</span>
                  )}
                </td>
                <td>
                  <div>{row.entity}</div>
                  <div className="text-xs text-navy/80">FYE {row.fye}</div>
                </td>
                {!limited && (
                  <>
                <td>
                  {!row.auditApplies ? (
                    <span className="text-xs text-navy/80">Tax only</span>
                  ) : row.audit ? (
                    <div className="flex flex-col items-start gap-1">
                      <StatusPill tone={row.audit.tone}>{row.audit.label}</StatusPill>
                      {row.audit.updated && <span className="text-xs text-navy/80">{row.audit.updated}</span>}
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
                        {row.tax.more > 0 && <span className="text-xs text-navy/80"> +{row.tax.more} more</span>}
                      </span>
                      <span className="text-xs text-navy/80">{row.tax.stage}</span>
                      <StatusPill tone={row.tax.tone}>{row.tax.text}</StatusPill>
                    </div>
                  ) : (
                    "—"
                  )}
                </td>
                <td>
                  <div>{row.manager ?? "No Manager yet"}</div>
                  <div className="text-xs text-navy/80">{row.partner ?? "—"}</div>
                  <div className="text-xs text-navy/80">Sourced: {row.sourcedBy}</div>
                </td>
                <td>
                  <div>{row.senior ?? "—"}</div>
                  {row.assigned.map((name) => (
                    <div key={name} className="text-xs text-navy/80">
                      {name}
                    </div>
                  ))}
                </td>
                  </>
                )}
                {limited && <td>{row.sourcedBy}</td>}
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
  );
}
