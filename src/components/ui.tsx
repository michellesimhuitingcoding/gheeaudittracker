import type { ReactNode } from "react";
import type { Tone } from "@/lib/status-tones";

// Shared Ghee Space building blocks: tables, status pills and
// form cards. Palette only (navy, cobalt, gold, alabaster, line); no motion.

export type { Tone };

const PILL_CLASSES: Record<Tone, string> = {
  // Active, completed, signed and lodged.
  cobalt: "border-cobalt/30 bg-cobalt/10 text-cobalt",
  // In progress, review, pending.
  gold: "border-gold/40 bg-gold/15 text-gold-ink",
  // Overdue, urgent.
  alert: "border-navy bg-navy text-gold",
  // Inactive, not started.
  muted: "border-line bg-alabaster text-navy/80",
};

// `wrap` lets a long label run onto a second line instead of overflowing.
export function StatusPill({ tone, wrap, children }: { tone: Tone; wrap?: boolean; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center ${wrap ? "whitespace-normal rounded-xl" : "whitespace-nowrap rounded-full"} border px-2.5 py-0.5 text-xs font-semibold ${PILL_CLASSES[tone]}`}
    >
      {children}
    </span>
  );
}

// A table in a white card with a navy header row and alternating rows
// (styles for `.data-table` live in globals.css).
export function DataTable({ className = "", children }: { className?: string; children: ReactNode }) {
  return (
    <div className={`w-full overflow-x-auto rounded-lg border border-line bg-white ${className}`}>
      <table className="data-table">{children}</table>
    </div>
  );
}

// A white card with a section header, for page panels and form groups.
export function Card({ title, children, className = "" }: { title?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`flex min-w-0 flex-col gap-4 rounded-lg border border-line bg-white p-6 ${className}`}>
      {title && <h2 className="border-b border-line pb-2 text-sm font-semibold text-navy">{title}</h2>}
      {children}
    </section>
  );
}

// Shown where the person can read but not key in. Grey, with a lock, so it never looks like a box you can type in.
export function ViewOnly({ children }: { children?: ReactNode }) {
  return (
    <p role="note" className="flex items-center gap-2 rounded-md bg-readonly px-3 py-2 text-sm font-medium text-navy">
      <span aria-hidden="true">🔒</span>
      <span>{children ?? "View only. You cannot change anything here."}</span>
    </p>
  );
}

// A form group: a card whose fields sit in a two-column grid (one on phones).
export function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card title={title}>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">{children}</div>
    </Card>
  );
}

export const inputClass =
  "w-full rounded-md border border-line bg-white px-3 py-2 text-sm text-navy disabled:bg-readonly disabled:text-navy/80";
export const labelClass = "flex min-w-0 flex-col gap-1.5 text-sm font-medium text-navy";
export const primaryButtonClass =
  "rounded-md bg-cobalt px-5 py-2 text-sm font-semibold text-white hover:bg-navy disabled:opacity-50";
export const secondaryButtonClass =
  "rounded-md border border-line bg-white px-4 py-2 text-sm font-medium text-navy hover:bg-alabaster disabled:opacity-50";
