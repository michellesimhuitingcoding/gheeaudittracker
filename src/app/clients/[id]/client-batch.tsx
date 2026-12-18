import { removeSsmExtensionAction, saveSsmExtensionAction } from "@/app/batch-actions";
import { RemoveExtensionButton, SsmExtensionForm } from "@/components/batch-forms";
import { Card, DataTable } from "@/components/ui";
import type { EntityType, Role, Service } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { formatDate, isoDate } from "@/lib/deadlines";
import { todayInMyt } from "@/lib/format";
import { getSettings } from "@/lib/settings/service";
import { SSM_KIND_LABELS, ssmFilings } from "@/lib/ssm/dates";
import { canRecordSsmExtension } from "@/lib/ssm/service";

type Client = {
  id: string;
  entityType: EntityType;
  services: Service[];
  fyeDay: number;
  fyeMonth: number;
  incorporationDate: Date | null;
};

const asDay = (value: string) => formatDate(new Date(`${value}T00:00:00Z`));

export async function SsmCard({ client, role }: { client: Client; role: Role }) {
  if (client.entityType !== "SDN_BHD") return null;
  const today = todayInMyt();
  const filings = ssmFilings(client, today, await getSettings());
  const extensions = await db.ssmExtension.findMany({ where: { clientId: client.id }, orderBy: { newDue: "desc" } });
  const effective = (filing: (typeof filings)[number]) => {
    const row = extensions.find((item) => item.kind === filing.kind && isoDate(item.forDate) === filing.forDate);
    return row ? isoDate(row.newDue) : filing.due;
  };
  const describe = (filing: { kind: keyof typeof SSM_KIND_LABELS; forDate: string }) =>
    `${SSM_KIND_LABELS[filing.kind]}, ${filing.kind === "ANNUAL_RETURN" ? "anniversary" : "year end"} ${asDay(filing.forDate)}`;
  const upcoming = (["FINANCIAL_STATEMENTS", "ANNUAL_RETURN"] as const).flatMap((kind) => {
    const next = filings.find((filing) => filing.kind === kind && effective(filing) >= today);
    return next ? [next] : [];
  });
  const canRecord = canRecordSsmExtension(role);

  return (
    <Card title="SSM deadlines">
      <ul className="flex flex-col gap-1 text-sm text-navy">
        {upcoming.map((filing) => (
          <li key={filing.kind}>
            {describe(filing)}: <strong>due {asDay(effective(filing))}</strong>
          </li>
        ))}
      </ul>
      {extensions.length > 0 && (
        <DataTable>
          <thead>
            <tr>
              <th>Extended filing</th>
              <th>Now due</th>
              <th>Reason</th>
              {canRecord && <th />}
            </tr>
          </thead>
          <tbody>
            {extensions.map((row) => (
              <tr key={row.id}>
                <td>{describe({ kind: row.kind, forDate: isoDate(row.forDate) })}</td>
                <td className="whitespace-nowrap">{formatDate(row.newDue)}</td>
                <td>{row.reason}</td>
                {canRecord && (
                  <td>
                    <RemoveExtensionButton action={removeSsmExtensionAction.bind(null, row.id)} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
      {canRecord && (
        <SsmExtensionForm
          action={saveSsmExtensionAction.bind(null, client.id)}
          filings={filings.map((filing) => ({ value: `${filing.kind}:${filing.forDate}`, label: `${describe(filing)} (due ${asDay(filing.due)})` }))}
        />
      )}
    </Card>
  );
}
