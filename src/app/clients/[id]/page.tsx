import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActivityBadge } from "@/components/activity-badge";
import { FormMessage } from "@/components/form-message";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { Card, StatusPill } from "@/components/ui";
import { lastActivity } from "@/lib/checkin/activity";
import {
  CLIENT_STATUS_LABELS,
  ENTITY_TYPE_LABELS,
  PAYMENT_STATUS_LABELS,
  SERVICE_LABELS,
  formatFye,
} from "@/lib/clients/options";
import { canAssignTeam, canChangeOwner, canChangePaymentStatus, canEditClient, canViewClient } from "@/lib/clients/permissions";
import { auditFirmOptions } from "@/lib/audit-firms/service";
import { clientPeopleOptions } from "@/lib/clients/queries";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/format";
import { stageLabel } from "@/lib/jobs/stages";
import { canCreateAuditJob, isAuditable } from "@/lib/jobs/service";
import { stageTone } from "@/lib/status-tones";
import { createAuditJobAction } from "../../jobs/actions";
import { NotesSection } from "../../notes/notes-section";
import { CreateJobForm } from "../../jobs/job-forms";
import {
  addExternalAuditorAction,
  assignTeamAction,
  removeExternalAuditorAction,
  updateClientAction,
  updateExternalAuditorAction,
} from "../actions";
import { ClientForm } from "../client-form";
import { TeamForm } from "../team-form";
import { AddExternalAuditor, ExternalAuditorRow } from "../external-auditors";

export const metadata: Metadata = { title: "Client" };

const dateOnly = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);

function Detail({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="flex flex-col">
      <dt className="text-xs text-navy/60">{label}</dt>
      <dd className="text-navy">{value || "—"}</dd>
    </div>
  );
}

async function ClientDetails({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ team?: string | string[] }>;
}) {
  const viewer = await requireStaff();
  const { id } = await params;
  const teamSaved = (await searchParams).team === "saved";
  const client = await db.client.findUnique({
    where: { id },
    include: {
      owner: { select: { name: true } },
      manager: { select: { name: true } },
      partner: { select: { name: true } },
      senior: { select: { name: true } },
      auditFirm: { select: { name: true } },
      signingPartners: { include: { partner: { select: { name: true } } } },
      assignedStaff: { include: { staff: { select: { name: true } } } },
      externalAuditors: { orderBy: { createdAt: "asc" } },
      auditJobs: {
        orderBy: { year: "desc" },
        select: {
          id: true,
          year: true,
          stage: true,
          createdAt: true,
          checkIns: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
          stageChanges: { orderBy: { at: "desc" }, take: 1, select: { at: true } },
        },
      },
    },
  });
  if (!client) notFound();
  const assignedStaffIds = client.assignedStaff.map((row) => row.staffId);
  if (!canViewClient(viewer, { ...client, assignedStaffIds })) return <NoPermission />;

  const lastChange = await db.auditLog.findFirst({
    where: { entityType: "Client", entityId: client.id },
    orderBy: [{ at: "desc" }, { id: "desc" }],
    select: { at: true, actor: { select: { name: true } } },
  });
  const signingPartnerIds = client.signingPartners.map((row) => row.partnerId);
  const editable = canEditClient(viewer, client);
  const canAssign = !editable && canAssignTeam(viewer, { ...client, assignedStaffIds });

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      {teamSaved && <FormMessage state={{ ok: true, message: "Team saved." }} />}
      {lastChange && (
        <p className="text-sm text-navy/70">
          Last updated by {lastChange.actor?.name ?? "—"} at {formatDateTime(lastChange.at)}
        </p>
      )}

      {editable ? (
        <ClientForm
          action={updateClientAction.bind(null, client.id)}
          values={{
            ...client,
            incorporationDate: dateOnly(client.incorporationDate),
            signingPartnerIds,
            assignedStaffIds,
          }}
          people={await clientPeopleOptions({ ...client, signingPartnerIds, assignedStaffIds })}
          auditFirms={await auditFirmOptions(client.auditFirmId)}
          ownerLocked={!canChangeOwner(viewer)}
          canEditPayment={canChangePaymentStatus(viewer)}
          submitLabel="Save changes"
        />
      ) : (
        <>
        {canAssign && (
          <TeamForm
            action={assignTeamAction.bind(null, client.id)}
            values={{ ...client, assignedStaffIds }}
            people={await clientPeopleOptions({ ...client, signingPartnerIds, assignedStaffIds })}
          />
        )}
        <Card title="Client details">
          <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <Detail label="Entity type" value={ENTITY_TYPE_LABELS[client.entityType]} />
          <Detail label="Registration no." value={client.regNo} />
          <Detail label="TIN" value={client.tin} />
          <Detail label="FYE" value={formatFye(client.fyeDay, client.fyeMonth)} />
          <Detail label="Incorporation date" value={dateOnly(client.incorporationDate)} />
          <Detail label="Sourced by" value={client.owner.name} />
          <Detail label="Manager" value={client.manager?.name} />
          <Detail label="Partner" value={client.partner?.name} />
          <Detail label="Senior" value={client.senior?.name} />
          <Detail label="Assigned staff" value={client.assignedStaff.map((row) => row.staff.name).join(", ")} />
          <Detail label="Services" value={client.services.map((service) => SERVICE_LABELS[service]).join(", ")} />
          <Detail label="Status" value={CLIENT_STATUS_LABELS[client.status]} />
          <Detail label="Payment status" value={PAYMENT_STATUS_LABELS[client.paymentStatus]} />
          <Detail label="Dormant" value={client.dormant ? "Yes" : "No"} />
          <Detail label="Prepare Form EA" value={client.prepareFormEA ? "Yes" : "No"} />
          <Detail label="Audit by" value={client.auditFirm?.name} />
          <Detail
            label="Signing partners"
            value={client.signingPartners.map((row) => row.partner.name).join(", ")}
          />
          <Detail label="Contact name" value={client.contactName} />
          <Detail label="Contact phone" value={client.contactPhone} />
          <Detail label="Contact email" value={client.contactEmail} />
          <Detail label="Address" value={client.address} />
          </dl>
        </Card>
        </>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      {isAuditable(client) && (
        <Card title="Audit jobs">
          {client.auditJobs.length === 0 && <p className="text-sm text-navy/70">No audit jobs yet.</p>}
          <ul className="flex flex-col divide-y divide-line text-sm">
            {client.auditJobs.map((job) => (
              <li key={job.id} className="flex flex-wrap items-center gap-2 py-2">
                <Link href={`/jobs/${job.id}`} className="font-medium text-navy underline">
                  FY {job.year}
                </Link>
                <StatusPill tone={stageTone(job.stage)}>{stageLabel(job.stage)}</StatusPill>
                <ActivityBadge
                  lastActivity={
                    lastActivity([job.createdAt, job.checkIns[0]?.createdAt, job.stageChanges[0]?.at]) ?? job.createdAt
                  }
                />
              </li>
            ))}
          </ul>
          {canCreateAuditJob(viewer, client) && (
            <CreateJobForm
              action={createAuditJobAction.bind(null, client.id)}
              defaultYear={new Date().getFullYear()}
            />
          )}
        </Card>
      )}

      <Card title="External auditors">
        {client.externalAuditors.length === 0 && <p className="text-sm text-navy/70">None recorded.</p>}
        {client.externalAuditors.map((auditor) =>
          editable ? (
            <ExternalAuditorRow
              key={auditor.id}
              values={{ ...auditor, auditDeadline: dateOnly(auditor.auditDeadline) }}
              updateAction={updateExternalAuditorAction.bind(null, auditor.id)}
              removeAction={removeExternalAuditorAction.bind(null, auditor.id)}
            />
          ) : (
            <dl key={auditor.id} className="grid grid-cols-2 gap-3 rounded-md border border-line bg-alabaster p-4 text-sm">
              <Detail label="Firm" value={auditor.firmName} />
              <Detail label="Contact" value={auditor.contact} />
              <Detail label="Audit deadline" value={dateOnly(auditor.auditDeadline)} />
              <Detail label="Status" value={auditor.status} />
            </dl>
          ),
        )}
        {editable && <AddExternalAuditor action={addExternalAuditorAction.bind(null, client.id)} />}
      </Card>
      </div>

      <NotesSection clientId={client.id} />
    </div>
  );
}

export default function ClientPage({ params, searchParams }: PageProps<"/clients/[id]">) {
  return (
    <PageShell title="Client" parent={{ label: "Clients", href: "/clients" }}>
      <Suspense fallback={null}>
        <ClientDetails params={params} searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}
