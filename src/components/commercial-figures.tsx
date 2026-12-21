import { FIGURE_LABELS, formatRm, type BaselineRow, type Figure, type Summary } from "@/lib/commercial/rules";

// One figure with its state beside it, so Confirmed, Preliminary and Carried forward are never mistaken for each other.
// A figure the viewer may not see is left blank (never shown as Not recorded or zero).
export function FigureCell({ figure }: { figure: Figure | null }) {
  if (!figure) return <span className="text-navy/80">—</span>;
  if (figure.state === "NOT_RECORDED") return <span className="text-navy/80">Not recorded</span>;
  if (figure.state === "NOT_APPLICABLE") return <span className="text-navy/80">Not applicable</span>;
  return (
    <span className="whitespace-nowrap">
      {formatRm(figure.cents)}
      <span className={`ml-1 text-xs ${figure.state === "CONFIRMED" ? "text-cobalt" : "text-gold-ink"}`}>{FIGURE_LABELS[figure.state]}</span>
    </span>
  );
}

export const CommercialHeads = () => <th>Sales and agreed fees</th>;

export function CommercialCells({ row }: { row: BaselineRow | undefined }) {
  return (
    <td className="min-w-52 text-xs">
      <div>Sales: <FigureCell figure={row?.sales ?? null} /></div>
      <div>Audit: <FigureCell figure={row?.audit ?? null} /></div>
      <div>Tax: <FigureCell figure={row?.tax ?? null} /></div>
    </td>
  );
}

type Counted = { confirmed: number; preliminary: number; carriedForward: number; confirmedN: number; preliminaryN: number; carriedForwardN: number };
const count = (n: number) => `${n} ${n === 1 ? "company" : "companies"}`;

// Only the states that have a figure are listed, with how many companies they cover. A state with nothing is left out,
// never shown as RM 0.00.
const part = (bucket: Counted, missing: number) => {
  const items = [
    bucket.confirmedN > 0 ? `Confirmed ${formatRm(bucket.confirmed)} (${count(bucket.confirmedN)})` : null,
    bucket.preliminaryN > 0 ? `Preliminary ${formatRm(bucket.preliminary)} (${count(bucket.preliminaryN)})` : null,
    bucket.carriedForwardN > 0 ? `Carried forward ${formatRm(bucket.carriedForward)} (${count(bucket.carriedForwardN)})` : null,
    missing > 0 ? `${missing} not recorded` : null,
  ].filter(Boolean);
  return items.length > 0 ? items.join(" · ") : "Nothing recorded";
};

// Totals for a selection of companies. Each company is counted once.
export function SummaryLine({ summary, label }: { summary: Summary; label?: string }) {
  const { sales, audit, tax, combined } = summary;
  return (
    <dl className="flex flex-col gap-0.5 text-xs text-navy/80">
      {label && <dt className="font-medium text-navy">{label}</dt>}
      <dd>Sales: {part(sales, sales.notRecorded)}</dd>
      <dd>Audit fee: {part(audit, audit.notRecorded)}</dd>
      <dd>Tax fee: {part(tax, tax.notRecorded)}</dd>
      <dd>
        Combined fee: {part(combined, 0)}
        {summary.incompleteCombined > 0 ? ` · ${summary.incompleteCombined} incomplete (a part not recorded)` : ""}
      </dd>
    </dl>
  );
}
