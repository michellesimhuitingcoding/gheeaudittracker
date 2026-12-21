"use client";

import Link from "next/link";
import { useState } from "react";
import { BulkAssignBar, type PersonChoice } from "@/app/clients/bulk-assign-bar";
import { ClosureBadge } from "@/components/closure-badge";
import { DespatchFlag } from "@/components/despatch-flag";
import { StatusPill, secondaryButtonClass, type Tone } from "@/components/ui";
import type { ClosureStage, ClosureType } from "@/generated/prisma/enums";

export type BoardCard = {
  id: string;
  clientId: string;
  // Opens the progress drawer on this page.
  href: string;
  name: string;
  closure: { type: ClosureType; stage: ClosureStage } | null;
  year: number;
  fy: string;
  people: string;
  days: number;
  // A finished audit whose despatch is not done.
  despatchNotDone?: boolean;
  tone: Tone;
  updated: string;
  // Whether the viewer may reassign this client, so the card can be ticked.
  editable: boolean;
  // Sourced by the viewer but managed by someone else.
  sourced: boolean;
};

export type BoardColumnData = { key: string; label: string; cards: BoardCard[] };

export function BoardColumns({
  columns,
  canSelect,
  managers,
  seniors,
  canChangeManager,
}: {
  columns: BoardColumnData[];
  canSelect: boolean;
  managers: PersonChoice[];
  seniors: PersonChoice[];
  canChangeManager: boolean;
}) {
  const [selecting, setSelecting] = useState(false);
  // Selected by client, since people are assigned to a client, not a single job.
  const [selected, setSelected] = useState<Set<string>>(new Set());

  function toggle(clientId: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(clientId)) next.delete(clientId);
      else next.add(clientId);
      return next;
    });
  }

  function stopSelecting() {
    setSelecting(false);
    setSelected(new Set());
  }

  return (
    <>
      {canSelect && (
        <div className="flex items-center gap-3 text-sm">
          <button
            type="button"
            aria-pressed={selecting}
            onClick={() => (selecting ? stopSelecting() : setSelecting(true))}
            className={selecting ? "rounded-md bg-cobalt px-4 py-2 font-semibold text-white" : secondaryButtonClass}
          >
            {selecting ? "Done selecting" : "Select"}
          </button>
          {selecting && <span className="text-navy/80">Tick the jobs to reassign. Clients you cannot change are greyed out.</span>}
        </div>
      )}

      <nav aria-label="Stages" className="flex flex-wrap gap-2 text-xs">
        {columns.map((column) => (
          <a
            key={column.key}
            href={`#stage-${column.key}`}
            className={`rounded-full border px-3 py-1 font-medium ${column.cards.length > 0 ? "border-navy bg-white text-navy" : "border-line text-navy/80"}`}
          >
            {column.label} · {column.cards.length}
          </a>
        ))}
      </nav>

      <div className="flex flex-col gap-3">
        {columns.map((column) => (
          <details
            key={column.key}
            id={`stage-${column.key}`}
            aria-label={column.label}
            open={column.cards.length > 0}
            className="overflow-hidden rounded-lg border border-line bg-white"
          >
            <summary className="flex cursor-pointer items-center justify-between gap-2 bg-navy px-3 py-2.5 text-xs font-bold uppercase tracking-wider text-white">
              <span>{column.label}</span>
              <span className="rounded-full bg-gold px-2 text-navy">{column.cards.length}</span>
            </summary>
            <div className="flex flex-col divide-y divide-line">
              {column.cards.length === 0 && <p className="p-3 text-sm text-navy/80">No jobs at this stage.</p>}
              {column.cards.map((card) => {
                const body = (
                  <>
                    <span className="min-w-56 flex-1 font-medium text-navy">
                      {card.name} <ClosureBadge closure={card.closure} />
                      {card.sourced && <span className="ml-2 text-xs font-semibold text-gold-ink">Sourced by you</span>}
                    </span>
                    <span className="rounded border border-line bg-white px-1.5 text-xs text-navy/80">{card.fy}</span>
                    <span className="w-56 text-xs text-navy/80">{card.people}</span>
                    <StatusPill tone={card.tone}>{card.days}d</StatusPill>
                    {card.despatchNotDone && <DespatchFlag />}
                    <span className="w-56 text-xs text-navy/80">{card.updated}</span>
                  </>
                );
                const rowClass = "flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2.5 text-sm";
                if (selecting) {
                  const checked = selected.has(card.clientId);
                  return (
                    <label
                      key={card.id}
                      className={`${rowClass} ${card.editable ? "cursor-pointer" : "opacity-50"} ${checked ? "bg-alabaster" : ""}`}
                    >
                      <input
                        type="checkbox"
                        aria-label={`Select ${card.name}`}
                        disabled={!card.editable}
                        checked={checked}
                        onChange={() => toggle(card.clientId)}
                      />
                      {body}
                    </label>
                  );
                }
                return (
                  <Link key={card.id} href={card.href} className={`${rowClass} hover:bg-alabaster`}>
                    {body}
                  </Link>
                );
              })}
            </div>
          </details>
        ))}
      </div>

      {selecting && selected.size > 0 && (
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
