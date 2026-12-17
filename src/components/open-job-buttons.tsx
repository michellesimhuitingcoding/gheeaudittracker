import Link from "next/link";
import { secondaryButtonClass } from "@/components/ui";

type Jobs = { clientId: string; auditJobId: string | null; canOpenAudit: boolean; openTaxJobIds: string[]; canOpenTax: boolean };

// Where the two buttons lead: to the job when there is one, otherwise to the form that opens it.
export function openJobLinks({ clientId, auditJobId, canOpenAudit, openTaxJobIds, canOpenTax }: Jobs) {
  const form = (anchor: string) => `/clients/${clientId}#${anchor}`;
  return {
    audit: auditJobId ? `/jobs/${auditJobId}` : canOpenAudit ? form("open-jobs") : null,
    tax: openTaxJobIds.length === 1 ? `/tax-jobs/${openTaxJobIds[0]}` : openTaxJobIds.length > 1 ? "/tax-jobs" : canOpenTax ? form("open-jobs") : null,
  };
}

export function OpenJobButtons({ audit, tax }: { audit: string | null; tax: string | null }) {
  if (!audit && !tax) return null;
  return (
    <div className="flex flex-wrap gap-3">
      {audit && (
        <Link href={audit} className={secondaryButtonClass}>
          View audit job
        </Link>
      )}
      {tax && (
        <Link href={tax} className={secondaryButtonClass}>
          View tax job
        </Link>
      )}
    </div>
  );
}
