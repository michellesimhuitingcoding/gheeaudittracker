import { Card } from "@/components/ui";
import { AUDIT_ACTIONS } from "@/lib/audit";
import { formatDate } from "@/lib/deadlines";
import { todayInMyt } from "@/lib/format";
import { canRecordLodgement, lodgementsFor } from "@/lib/lodgement/service";
import type { Role } from "@/generated/prisma/enums";
import { saveLodgementAction } from "./lodgement-actions";
import { LodgementForm } from "./lodgement-forms";

// Malaysian date of a moment in time.
const day = (at: Date) => formatDate(new Date(`${todayInMyt(at)}T00:00:00Z`));
const dmy = (date: string) => date.split("-").reverse().join("/");

// Accounts lodged before Ghee Space. Recording one changes no audit stage, billing, Form C or MITRS.
export async function LodgementCard({ viewer, clientId, entityType }: { viewer: { id: string; role: Role }; clientId: string; entityType: string }) {
  if (entityType !== "SDN_BHD") return null;
  const [rows, canRecord] = await Promise.all([lodgementsFor(clientId), canRecordLodgement(viewer, clientId)]);
  const recorded = rows.filter((row) => row.record || row.history.length > 0);
  const open = rows.filter((row) => !row.record && !row.mbrs);
  if (recorded.length === 0 && !(canRecord && open.length > 0)) return null;
  const action = saveLodgementAction.bind(null, clientId);
  return (
    <div id="lodgement" className="scroll-mt-20">
      <Card title="Historical lodgement (before Ghee Space)">
        <ul className="flex flex-col gap-3 text-sm text-navy">
          {recorded.map((row) => (
            <li key={row.periodId} className="flex flex-col gap-1">
              <p>
                <span className="font-semibold">Year end {dmy(row.end)}:</span>{" "}
                {row.record ? `lodged ${dmy(row.record.lodgedOn)} · SSM ref ${row.record.ssmReference} · evidence: ${row.record.evidence} · recorded by ${row.record.by} on ${day(row.record.at)}` : "record withdrawn"}
              </p>
              <details>
                <summary className="cursor-pointer text-cobalt">History</summary>
                <ul className="list-disc pl-5">
                  {row.history.map((entry, index) => (
                    <li key={index}>
                      {day(entry.at)} · {AUDIT_ACTIONS[entry.action as keyof typeof AUDIT_ACTIONS] ?? entry.action} by {entry.by}
                      {entry.changes.before ? ` · was: ${entry.changes.before}` : ""}
                      {entry.changes.after ? ` · now: ${entry.changes.after}` : ""}
                      {entry.changes.reason ? ` · reason: ${entry.changes.reason}` : ""}
                    </li>
                  ))}
                </ul>
              </details>
              {canRecord && row.record && (
                <details>
                  <summary className="cursor-pointer text-cobalt">Correct this record</summary>
                  <LodgementForm action={action} today={todayInMyt()} periods={[{ id: row.periodId, label: dmy(row.end) }]} record={row.record} />
                </details>
              )}
            </li>
          ))}
        </ul>
        {canRecord && open.length > 0 && (
          <details className="mt-3">
            <summary className="cursor-pointer text-sm font-semibold text-cobalt">Record accounts already lodged</summary>
            <p className="my-2 text-sm text-navy/80">Only for accounts SSM has already received. Take the date and reference from the SSM acknowledgement.</p>
            <LodgementForm action={action} today={todayInMyt()} periods={open.map((row) => ({ id: row.periodId, label: dmy(row.end) }))} />
          </details>
        )}
      </Card>
    </div>
  );
}
