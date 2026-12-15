import type { Metadata } from "next";
import { Suspense } from "react";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { Card, DataTable } from "@/components/ui";
import { MANAGE_AUDIT_FIRMS } from "@/lib/audit-firms/schema";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { hasRole } from "@/lib/permissions";
import { addAuditFirmAction, renameAuditFirmAction, setAuditFirmActiveAction } from "./actions";
import { AddAuditFirmForm, AuditFirmRow } from "./auditor-forms";

export const metadata: Metadata = { title: "Auditors" };

async function Auditors() {
  const viewer = await requireStaff();
  if (!hasRole(viewer.role, MANAGE_AUDIT_FIRMS)) return <NoPermission />;

  const firms = await db.auditFirm.findMany({
    orderBy: [{ internal: "desc" }, { active: "desc" }, { name: "asc" }],
    select: { id: true, name: true, internal: true, active: true },
  });

  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-navy/70">
        Firms listed here are the choices for a client&apos;s &ldquo;Audit by&rdquo;. A hidden firm is no longer offered,
        but clients already using it keep it.
      </p>
      <DataTable className="max-w-3xl">
        <thead>
          <tr>
            <th>Firm</th>
            <th>Type</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {firms.map((firm) => (
            <AuditFirmRow
              key={firm.id}
              name={firm.name}
              internal={firm.internal}
              active={firm.active}
              renameAction={renameAuditFirmAction.bind(null, firm.id)}
              toggleAction={setAuditFirmActiveAction.bind(null, firm.id, !firm.active)}
            />
          ))}
        </tbody>
      </DataTable>
      <Card title="Add an external auditor">
        <AddAuditFirmForm action={addAuditFirmAction} />
      </Card>
    </div>
  );
}

export default function AuditorsPage() {
  return (
    <PageShell title="Auditors">
      <Suspense fallback={null}>
        <Auditors />
      </Suspense>
    </PageShell>
  );
}
