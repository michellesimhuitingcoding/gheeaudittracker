import type { ExtensionItem } from "@/lib/home/extensions";
import { formatDate } from "@/lib/deadlines";

// The Partner's requests for more Pre-Audit time, under their own heading. Each opens the job at the decision.
export function ExtensionRequestList({ items }: { items: ExtensionItem[] }) {
  if (items.length === 0) return null;
  return (
    <section id="q-extensions" aria-label="Pre-Audit extension requests" className="flex scroll-mt-20 flex-col gap-3">
      <h2 className="text-lg font-bold text-navy">Pre-Audit extension requests ({items.length})</h2>
      <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-xl border border-line bg-white shadow-sm">
        {items.map((item) => (
          <li key={item.jobId} className="flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-0 flex-1 basis-60">
              <p className="text-base font-semibold text-navy">
                {item.clientName} · {item.fy}
              </p>
              <p className="text-sm text-navy">
                Deadline {item.deadline ? formatDate(item.deadline) : "not set"} → asks for <strong>{formatDate(item.requestedDate)}</strong> · Request no. {item.times}
              </p>
              <p className="text-sm text-navy/80">
                {item.requestedBy}: {item.reason}
              </p>
            </div>
            {/* A full page load, so the job opens at the section holding the decision. */}
            <a href={`/jobs/${item.jobId}#pre-audit`} className="rounded-lg bg-navy px-5 py-2.5 text-sm font-semibold text-gold hover:bg-cobalt hover:text-white">
              Decide
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
