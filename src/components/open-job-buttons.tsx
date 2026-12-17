import Link from "next/link";
import { primaryButtonClass } from "@/components/ui";

// The big "open a job" buttons for the client's Manager. They lead to the forms on the client page.
export function OpenJobButtons({ clientId, audit, tax }: { clientId: string; audit: boolean; tax: boolean }) {
  if (!audit && !tax) return null;
  return (
    <div className="flex flex-wrap gap-3">
      {audit && (
        <Link href={`/clients/${clientId}#audit-jobs`} className={primaryButtonClass}>
          Open Audit Job
        </Link>
      )}
      {tax && (
        <Link href={`/clients/${clientId}#tax-jobs`} className={primaryButtonClass}>
          Open Tax Job
        </Link>
      )}
    </div>
  );
}
