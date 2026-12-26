import { Card } from "@/components/ui";
import { formatDate } from "@/lib/deadlines";
import { db } from "@/lib/db";
import { loadCommercial } from "@/lib/commercial/card";
import type { CommercialTeam } from "@/lib/commercial/permissions";
import { SALES_SOURCE_LABELS, SALES_STATUS_LABELS, formatRm } from "@/lib/commercial/rules";
import type { Role } from "@/generated/prisma/enums";
import { accountItems, type PreAuditContent } from "@/lib/preaudit/content";
import { getSettings } from "@/lib/settings/service";
import { ssmDue } from "@/lib/ssm/dates";
import { calculateDueDate } from "@/lib/tax/forms";

function Fact({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-navy/70">{label}</dt>
      <dd className="text-base font-semibold text-navy">{value}</dd>
      {sub && <dd className="text-xs text-navy/80">{sub}</dd>}
    </div>
  );
}

// Read-only facts at the top of the Pre-Audit, for everyone who may open it. Nothing here is stored or filed.
export async function PreAuditSummary({ viewer, client, entityType, periodEnd, deadline, content }: { viewer: { id: string; role: Role }; client: { id: string; fyeDay: number; fyeMonth: number } & CommercialTeam; entityType: string; periodEnd: string | null; deadline: Date | null; content: PreAuditContent }) {
  const clientId = client.id;
  const at = periodEnd ? new Date(`${periodEnd}T00:00:00Z`) : null;
  const sdn = entityType === "SDN_BHD";
  const [card, ssmExtension, formC, settings] = await Promise.all([
    // The same permission-checked reader as the sales card: someone who may not see sales gets none here either.
    loadCommercial(viewer, client),
    at && sdn ? db.ssmExtension.findFirst({ where: { clientId, kind: "FINANCIAL_STATEMENTS", forDate: at }, orderBy: { createdAt: "desc" }, select: { newDue: true } }) : null,
    at && sdn ? db.taxJob.findFirst({ where: { clientId, form: "FORM_C", periodEnd: at }, select: { dueDate: true } }) : null,
    getSettings(),
  ]);
  const sales = card.canViewSales ? (card.sales.find((row) => row.periodEnd === periodEnd)?.current ?? null) : null;
  const items = accountItems(content);
  const applicable = items.filter((item) => item.status !== "NOT_APPLICABLE");
  const received = applicable.filter((item) => item.status === "RECEIVED").length;
  const missing = applicable.filter((item) => item.status !== "RECEIVED");
  const day = (iso: string | null | undefined) => (iso ? formatDate(new Date(`${iso}T00:00:00Z`)) : "Not recorded");
  const ssm = !sdn || !periodEnd ? null : ssmExtension ? formatDate(ssmExtension.newDue) : day(ssmDue("FINANCIAL_STATEMENTS", periodEnd, settings));
  const formCDue = !sdn || !periodEnd ? null : formC?.dueDate ? formatDate(formC.dueDate) : day(calculateDueDate("FORM_C", periodEnd));
  return (
    <Card>
      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {card.canViewSales && <Fact label="Annual sales" value={sales ? formatRm(sales.amountCents) : "Not recorded"} sub={sales ? `${SALES_STATUS_LABELS[sales.status]} · ${SALES_SOURCE_LABELS[sales.source]}` : undefined} />}
        <Fact label="Accounts received" value={`${received} of ${applicable.length}`} sub={missing.length > 0 ? `${missing.length} still to receive or check (see Documents)` : "All received"} />
        <Fact label="Pre-Audit deadline" value={deadline ? formatDate(deadline) : "Not recorded"} />
        {ssm && <Fact label="SSM accounts / EPC due" value={ssm} sub={`Form C due ${formCDue}`} />}
      </dl>
    </Card>
  );
}
