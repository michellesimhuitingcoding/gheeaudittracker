import { Card } from "@/components/ui";
import { SalesSection } from "@/app/clients/[id]/commercial-card";
import { recordSalesAction } from "@/app/clients/actions";
import type { Role } from "@/generated/prisma/enums";
import { loadCommercial } from "@/lib/commercial/card";
import { twelveMonthsTo } from "@/lib/commercial/defaults";
import { periodDatesOf } from "@/lib/periods/service";
import type { CommercialTeam } from "@/lib/commercial/permissions";
import { baselineRows } from "@/lib/commercial/planning";
import { FIGURE_LABELS, formatRm, type Figure } from "@/lib/commercial/rules";

const text = (figure: Figure | null) => (figure === null ? null : figure.state === "NOT_RECORDED" ? "Not recorded" : figure.state === "NOT_APPLICABLE" ? "Not applicable" : `${formatRm(figure.cents)} (${FIGURE_LABELS[figure.state]})`);

// The sales figure the Pre-Audit needs, written to the company's own record (the same one Client Details shows), so
// nothing is typed twice. Seniors and Juniors on the job enter and read sales. They never receive the agreed fees.
export async function PreAuditFinancials({ viewer, client, year, periodEnd }: { viewer: { id: string; role: Role }; client: { id: string; fyeDay: number; fyeMonth: number } & CommercialTeam; year: number; periodEnd: string }) {
  const card = await loadCommercial(viewer, client);
  if (!card.canViewSales && !card.canViewFees) return null;
  // The job's own period: its year end, and its start when the company's records give one (otherwise twelve months back, which the person can change).
  const known = await periodDatesOf(client.id, periodEnd);
  const period = { start: known.start ?? twelveMonthsTo(periodEnd), end: periodEnd };
  // This job's period and the one before it, so the figures can be compared.
  const periods = card.sales.filter((row) => row.periodEnd <= period.end).slice(0, 2);
  const shown = { ...card, sales: periods, comparison: card.comparison && periods.length === card.sales.length ? card.comparison : null };
  const [row] = card.canViewFees ? await baselineRows(viewer, [{ id: client.id, fyeDay: client.fyeDay, fyeMonth: client.fyeMonth, team: client, periodEnd }], year) : [];
  return (
    <div id="financials" className="scroll-mt-20">
      <Card title="Annual sales for this audit">
        <div className="flex flex-col gap-3">
          <p className="text-sm text-navy/80">
            Financial period ending {period.end.split("-").reverse().join("/")}. What you save here is the company&rsquo;s own record. It also shows under Client details, so it is entered once.
          </p>
          {card.canViewSales && <SalesSection card={shown} action={recordSalesAction.bind(null, client.id)} defaults={period} />}
          {row && (
            <p className="rounded-md bg-readonly px-3 py-2 text-sm text-navy">
              Agreed fees for this period: Audit {text(row.audit)} · Tax {text(row.tax)}. Changed under Client details.
            </p>
          )}
        </div>
      </Card>
    </div>
  );
}
