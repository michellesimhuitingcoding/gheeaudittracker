import Link from "next/link";
import type { Role } from "@/generated/prisma/enums";
import { DataTable } from "@/components/ui";
import { waitingOnMe } from "@/lib/home/waiting";

const SHOWN = 15;

// The jobs that are waiting on this person, on the Home page. Nothing is shown when nothing is.
export async function WaitingList({ viewer }: { viewer: { id: string; role: Role } }) {
  const items = await waitingOnMe(viewer);
  if (items.length === 0) return null;
  return (
    <section aria-label="Waiting on you" className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-navy/70">Waiting on you ({items.length})</h2>
      <DataTable>
        <thead>
          <tr>
            <th>Client or staff</th>
            <th>Job</th>
            <th>Stage</th>
            <th>Waiting</th>
          </tr>
        </thead>
        <tbody>
          {items.slice(0, SHOWN).map((item) => (
            <tr key={item.key}>
              <td>
                <Link href={item.href} className="font-medium text-navy underline hover:text-cobalt">
                  {item.clientName}
                </Link>
              </td>
              <td>{item.what}</td>
              <td>{item.stage}</td>
              <td>{item.days === 0 ? "Today" : `${item.days} ${item.days === 1 ? "day" : "days"}`}</td>
            </tr>
          ))}
        </tbody>
      </DataTable>
      {items.length > SHOWN && (
        <p className="text-sm text-navy/70">
          And {items.length - SHOWN} more. See the <Link href="/jobs" className="underline">Jobs</Link> page.
        </p>
      )}
    </section>
  );
}
