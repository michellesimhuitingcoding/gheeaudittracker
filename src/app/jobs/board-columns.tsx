"use client";

import Link from "next/link";
import { useState } from "react";
import { BulkAssignBar, type PersonChoice } from "@/app/clients/bulk-assign-bar";
import { ClosureBadge } from "@/components/closure-badge";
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
  people: string;
  days: number;
  tone: Tone;
  updated: string;
  // Whether the viewer may reassign this client, so the card can be ticked.
  editable: boolean;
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
          {selecting && <span className="text-navy/70">Tick the jobs to reassign. Clients you cannot change are greyed out.</span>}
        </div>
      )}

      <div className="flex gap-3 overflow-x-auto pb-2">
        {columns.map((column) => (
          <section
            key={column.key}
            aria-label={column.label}
            className="flex max-h-[calc(100vh-220px)] w-64 shrink-0 flex-col overflow-y-auto rounded-lg border border-line bg-white"
          >
            <h2 className="sticky top-0 z-10 flex items-center justify-between gap-2 bg-navy px-3 py-2.5 text-xs font-bold uppercase tracking-wider text-white">
              <span className="truncate">{column.label}</span>
              <span className="rounded-full bg-gold px-2 text-navy">{column.cards.length}</span>
            </h2>
            <div className="flex flex-col gap-1.5 p-2">
              {column.cards.map((card) => {
                const body = (
                  <>
                    <span className="flex items-start justify-between gap-2">
                      <span className="font-medium text-navy">
                        {card.name} <ClosureBadge closure={card.closure} />
                      </span>
                      <span className="shrink-0 rounded border border-line bg-white px-1.5 text-xs text-navy/70">FY {card.year}</span>
                    </span>
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-navy/70">
                      <span>{card.people}</span>
                      <StatusPill tone={card.tone}>{card.days}d</StatusPill>
                      <span>{card.updated}</span>
                    </span>
                  </>
                );
                const cardClass = "flex flex-col gap-1 rounded-md border bg-alabaster p-2 text-sm";
                if (selecting) {
                  const checked = selected.has(card.clientId);
                  return (
                    <label
                      key={card.id}
                      className={`${cardClass} ${card.editable ? "cursor-pointer" : "opacity-50"} ${checked ? "border-cobalt" : "border-line"}`}
                    >
                      <input
                        type="checkbox"
                        className="sr-only"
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
                  <Link key={card.id} href={card.href} className={`${cardClass} border-line hover:border-cobalt`}>
                    {body}
                  </Link>
                );
              })}
            </div>
          </section>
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
