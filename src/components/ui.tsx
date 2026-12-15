import Link from "next/link";
import type { ReactNode } from "react";
import type { Tone } from "@/lib/status-tones";

// Shared GHEE SPACE building blocks: tables, status pills, stat cards and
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
  muted: "border-line bg-alabaster text-navy/70",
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

export function StatCard({
  label,
  value,
  context,
  href,
  accent = "cobalt",
}: {
  label: string;
  value: ReactNode;
  context?: ReactNode;
  href?: string;
  accent?: "cobalt" | "gold";
}) {
  const className = `flex min-w-0 flex-col gap-1 rounded-lg border border-t-4 border-line bg-white p-5 ${
    accent === "gold" ? "border-t-gold" : "border-t-cobalt"
  } ${href ? "hover:border-cobalt hover:border-t-cobalt" : ""}`;
  const body = (
    <>
      <span className="text-xs font-semibold uppercase tracking-wider text-navy/70">{label}</span>
      <span className="text-2xl font-bold text-navy">{value}</span>
      {context && <span className="text-xs text-navy/70">{context}</span>}
    </>
  );
  return href ? (
    <Link href={href} className={className}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}

export function StatGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">{children}</div>;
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

// A form group: a card whose fields sit in a two-column grid (one on phones).
export function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card title={title}>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">{children}</div>
    </Card>
  );
}

export const inputClass =
  "w-full rounded-md border border-line bg-white px-3 py-2 text-sm text-navy disabled:bg-alabaster";
export const labelClass = "flex min-w-0 flex-col gap-1.5 text-sm font-medium text-navy";
export const primaryButtonClass =
  "rounded-md bg-cobalt px-5 py-2 text-sm font-semibold text-white hover:bg-navy disabled:opacity-50";
export const secondaryButtonClass =
  "rounded-md border border-line bg-white px-4 py-2 text-sm font-medium text-navy hover:bg-alabaster disabled:opacity-50";
