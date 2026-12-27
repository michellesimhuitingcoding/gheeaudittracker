import type { ReactNode } from "react";
import type { ChecklistQueue } from "@/lib/home/partner";

const SHOWN = 3;

function Rows({ rows }: { rows: ChecklistQueue["rows"] }) {
  return (
    <ul className="flex flex-col divide-y divide-line">
      {rows.map((row) => (
        <li key={row.key} className="flex flex-wrap items-center gap-3 p-4">
          <div className="min-w-0 flex-1 basis-60">
            <p className="text-base font-semibold text-navy">{row.title}</p>
            <p className="text-sm text-navy/80">{row.detail}</p>
          </div>
          <a href={row.href} className="rounded-lg bg-navy px-5 py-2.5 text-sm font-semibold text-gold hover:bg-cobalt hover:text-white">
            {row.action}
          </a>
        </li>
      ))}
    </ul>
  );
}

// The Home checklist: large counts first, then each list with its first few lines.
export function HomeChecklist({ queues, partner, extensions, extensionList }: { queues: ChecklistQueue[]; partner: boolean; extensions: number; extensionList: ReactNode }) {
  const open = queues.filter((queue) => !queue.quiet && queue.rows.length > 0);
  const byId = (id: string) => queues.find((queue) => queue.id === id)!;
  // The Partner always sees the same four counts; everyone else sees their own first four.
  const tiles = partner ? [byId("preaudit"), { id: "extensions", title: "Extension requests", rows: { length: extensions } }, byId("review"), byId("overdue")] : open.slice(0, 4);
  const section = (queue: ChecklistQueue) => (
    <section key={queue.id} id={`q-${queue.id}`} aria-label={queue.title} className="scroll-mt-20 overflow-hidden rounded-xl border border-line bg-white shadow-sm">
      <h2 className="border-b border-line px-4 py-3 text-lg font-bold text-navy">
        {queue.title} ({queue.rows.length})
      </h2>
      <Rows rows={queue.rows.slice(0, SHOWN)} />
      {queue.rows.length > SHOWN && (
        <details className="border-t border-line">
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-cobalt">Show {queue.rows.length - SHOWN} more</summary>
          <Rows rows={queue.rows.slice(SHOWN)} />
        </details>
      )}
    </section>
  );
  return (
    <div className="flex flex-col gap-4">
      {tiles.length > 0 && (
        <nav aria-label="What needs you" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {tiles.map((tile) => (
            <a key={tile.id} href={`#q-${tile.id}`} className={`rounded-xl border-2 bg-white p-4 ${tile.rows.length === 0 ? "border-line" : tile.id === "overdue" ? "border-red-700 bg-red-50 text-red-800" : "border-gold"}`}>
              <span className="block text-3xl font-bold leading-tight">
                {tile.id === "overdue" && tile.rows.length > 0 ? "▲ " : ""}
                {tile.rows.length}
              </span>
              <span className="text-base font-medium">{tile.title}</span>
            </a>
          ))}
        </nav>
      )}
      {partner && open.length === 0 && extensions === 0 && <p className="rounded-xl border-2 border-dashed border-gold bg-white p-6 text-center text-base font-medium text-navy">All settled. Nothing is waiting on you.</p>}
      {/* In the order to settle them: approvals, then extension requests, then the rest. */}
      {open.filter((queue) => queue.id === "preaudit").map(section)}
      {extensionList}
      {open.filter((queue) => queue.id !== "preaudit").map(section)}
      {queues
        .filter((queue) => queue.quiet && queue.rows.length > 0)
        .map((queue) => (
          <details key={queue.id} className="overflow-hidden rounded-xl border border-line bg-white">
            <summary className="cursor-pointer px-4 py-3 text-base font-semibold text-navy">
              {queue.title} ({queue.rows.length})
            </summary>
            <Rows rows={queue.rows} />
          </details>
        ))}
    </div>
  );
}
