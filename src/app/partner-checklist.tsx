import type { ReactNode } from "react";
import type { ChecklistQueue } from "@/lib/home/partner";

const SHOWN = 5;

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

// The Home checklist: the same three counts for everyone, then the lists. Long lists are shortened or scroll, and the count always shows.
export function HomeChecklist({ queues, extensions, extensionList }: { queues: ChecklistQueue[]; extensions: number; extensionList: ReactNode }) {
  const [today, week, urgent, verify] = queues;
  const tiles = [{ ...today, rows: { length: today.rows.length + extensions } }, week, urgent];
  const section = (queue: ChecklistQueue) => {
    if (queue.rows.length === 0) return null;
    const red = queue.id === "urgent";
    // Neither confirmed overdue nor lodgement still to be checked is folded away: both scroll within their own box.
    const full = red || queue.id === "verify";
    // Statutory items are never behind "Show more".
    const shown = Math.max(SHOWN, queue.rows.filter((row) => row.statutory).length);
    return (
      <section key={queue.id} id={`q-${queue.id}`} aria-label={queue.title} className={`scroll-mt-20 overflow-hidden rounded-xl border bg-white shadow-sm ${red ? "border-red-700" : "border-line"}`}>
        <h2 className={`border-b border-line px-4 py-3 text-lg font-bold ${red ? "bg-red-50 text-red-800" : "text-navy"}`}>
          {queue.title} ({queue.rows.length})
        </h2>
        {/* Statutory items are never folded away: the urgent list scrolls within its own box. */}
        {full ? (
          <div className="max-h-[26rem] overflow-y-auto">
            <Rows rows={queue.rows} />
          </div>
        ) : (
          <>
            <Rows rows={queue.rows.slice(0, shown)} />
            {queue.rows.length > shown && (
              <details className="border-t border-line">
                <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-cobalt">Show {queue.rows.length - shown} more</summary>
                <Rows rows={queue.rows.slice(shown)} />
              </details>
            )}
          </>
        )}
      </section>
    );
  };
  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="What needs you" className="grid grid-cols-3 gap-3">
        {tiles.map((tile) => (
          <a key={tile.id} href={`#q-${tile.id}`} className={`rounded-xl border-2 bg-white p-4 ${tile.rows.length === 0 ? "border-line" : tile.id === "urgent" ? "border-red-700 bg-red-50 text-red-800" : "border-gold"}`}>
            <span className="block text-3xl font-bold leading-tight">
              {tile.id === "urgent" && tile.rows.length > 0 ? "▲ " : ""}
              {tile.rows.length}
            </span>
            <span className="text-base font-medium">{tile.title}</span>
          </a>
        ))}
      </nav>
      {section(today)}
      {extensionList}
      {section(week)}
      {section(urgent)}
      {section(verify)}
      {queues
        .filter((queue) => queue.quiet && queue.rows.length > 0)
        .map((queue) => (
          <details key={queue.id} id={`q-${queue.id}`} className="overflow-hidden rounded-xl border border-line bg-white">
            <summary className="cursor-pointer px-4 py-3 text-base font-semibold text-navy">
              {queue.title} ({queue.rows.length})
            </summary>
            <Rows rows={queue.rows} />
          </details>
        ))}
    </div>
  );
}
