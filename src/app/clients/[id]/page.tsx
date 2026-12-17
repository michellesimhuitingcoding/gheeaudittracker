import { TimesheetLockButton } from "../../jobs/job-forms";
import { setClientRemovedAction } from "../actions";
import { canRemoveClient } from "@/lib/clients/remove";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment, Suspense } from "react";
import { ActivityBadge } from "@/components/activity-badge";
import { PageShell } from "@/components/page-shell";
import { Card, DataTable, StatusPill } from "@/components/ui";
import { lastActivity } from "@/lib/checkin/activity";
import {
  CLIENT_STATUS_LABELS,
  ENTITY_TYPE_LABELS,
  PAYMENT_STATUS_LABELS,
  SERVICE_LABELS,
  formatFye,
} from "@/lib/clients/options";
import {
  canChangeClientLeads,
  canChangeOwner,
  canChangePaymentStatus,
  canEditClient,
  canEditIdentity,
} from "@/lib/clients/permissions";
import { CountsCard, SsmCard } from "./client-batch";
import { auditFirmOptions } from "@/lib/audit-firms/service";
import { clientPeopleOptions } from "@/lib/clients/queries";
import { requireStaff } from "@/lib/current-staff";
import { COUNTS } from "@/lib/counts/kinds";
import { db } from "@/lib/db";
import type { TaxForm } from "@/generated/prisma/enums";
import { formatDate } from "@/lib/deadlines";
import { formatDateTime } from "@/lib/format";
import { stageLabel } from "@/lib/jobs/stages";
import { canCreateAuditJob, isAuditable } from "@/lib/jobs/service";
import { stageTone } from "@/lib/status-tones";
import { setFormEFieldsAction } from "../../tax-jobs/actions";
import { FormEFieldsForm } from "../../tax-jobs/tax-forms";
import { OTHER_SERVICE_IDEAS, TAX_FORM_GROUPS, TAX_FORM_LABELS, TAX_FORM_NAMES, mainFormFor, needsMitrs, taxStageName } from "@/lib/tax/forms";
import { isManagerRole } from "@/lib/roles";
import { canCreateTaxJob } from "@/lib/tax/permissions";
import { canAskRemark, canWriteRemark } from "@/lib/remarks/service";
import { RemarkBlock, remarkInclude } from "../../remarks/remark-block";
import { openJobsAction } from "../actions";
import { OpenJobsForm } from "./open-jobs";
import {
  addExternalAuditorAction,
  removeExternalAuditorAction,
  updateClientAction,
  updateExternalAuditorAction,
} from "../actions";
import { ClientForm } from "../client-form";
import { BillingTab } from "./billing-tab";
import { canAdvanceLock } from "@/lib/timesheet/lock";
import { ClientTabs } from "./client-tabs";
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

async function ClientDetails({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireStaff();
  const { id } = await params;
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
      ...remarkInclude,
      taxJobs: { orderBy: [{ periodEnd: "desc" }, { form: "asc" }], select: { id: true, form: true, title: true, periodEnd: true, stage: true, dueDate: true, submittedOn: true, taxPaidOn: true, mitrsUploadedAt: true } },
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
  // Everyone sees every client in full, read-only. Only the client's team works on its jobs.
  const team = { ...client, assignedStaffIds };

  const lastChange = await db.auditLog.findFirst({
    where: { entityType: "Client", entityId: client.id },
    orderBy: [{ at: "desc" }, { id: "desc" }],
    select: { at: true, actor: { select: { name: true } } },
  });
  const signingPartnerIds = client.signingPartners.map((row) => row.partnerId);
  const editable = canEditClient(viewer, client);
  const canOpenAudit = isAuditable(client) && canCreateAuditJob(viewer, client);
  const canOpenTax = client.services.includes("TAX") && canCreateTaxJob(viewer, { ...team, signingPartnerIds });
  const people = editable || canOpenAudit || canOpenTax ? await clientPeopleOptions({ ...client, signingPartnerIds, assignedStaffIds }) : null;
  const choice = people ? { seniors: people.seniors, assignable: people.assignable, seniorId: client.seniorId, assignedStaffIds } : undefined;
  const thisYear = new Date().getFullYear();
  const formCByItself = isAuditable(client);
  const mainForm = mainFormFor(client.entityType);
  // The forms opened with most years' work are ticked; every other one is in the list beside them.
  const advance: TaxForm = client.entityType === "SDN_BHD" || client.entityType === "PLT" ? "CP204" : "CP500";
  const ticks: TaxForm[] = [...(formCByItself ? [] : [mainForm]), advance, "FORM_E"];
  const formLabel = (form: TaxForm) => (form === "OTHER" ? TAX_FORM_LABELS[form] : `${TAX_FORM_LABELS[form]} — ${TAX_FORM_NAMES[form]}`);

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <ClientTabs
        above={
          <>
      <div className="flex flex-col gap-1">
        <h2 className="text-xl font-semibold text-navy">{client.name}</h2>
        <p className="text-sm text-navy/70">
          {[ENTITY_TYPE_LABELS[client.entityType], client.regNo, `FYE ${formatFye(client.fyeDay, client.fyeMonth)}`, client.dormant && client.status === "ACTIVE" ? "Dormant" : CLIENT_STATUS_LABELS[client.status]]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <p className="text-sm text-navy/70">
          Manager: {client.manager?.name ?? "—"} · Partner: {client.partner?.name ?? "—"} · Person in charge: {client.senior?.name ?? "—"}
        </p>
      </div>
      {lastChange && (
        <p className="text-sm text-navy/70">
          Last updated by {lastChange.actor?.name ?? "—"} at {formatDateTime(lastChange.at)}
        </p>
      )}

            {client.status === "INACTIVE" && canRemoveClient(viewer.role) && (
              <div className="flex flex-col items-start gap-2 rounded-lg border border-line bg-white p-4 text-sm text-navy">
                <p>
                  {client.removedAt
                    ? "This company is removed from the Master Listing. Its records are kept."
                    : "Once the change of auditor is done, remove this company from the Master Listing. Its records are kept."}
                </p>
                <TimesheetLockButton
                  action={setClientRemovedAction.bind(null, client.id, !client.removedAt)}
                  label={client.removedAt ? "Put back on the listing" : "Remove from Master Listing"}
                />
              </div>
            )}
      {isManagerRole(viewer.role) && !client.managerId && (
        <p className="text-sm font-semibold text-gold-ink">No Manager is set, so no job can be opened yet.</p>
      )}
          </>
        }
        tabs={[
          { key: "jobs", label: "Jobs", content: <div className="flex flex-col gap-6">
      {(canOpenAudit || canOpenTax) && (
        <div id="open-jobs" className="scroll-mt-20">
          <Card title="Open jobs">
            <OpenJobsForm
              action={openJobsAction.bind(null, client.id)}
              year={thisYear}
              audit={canOpenAudit ? { ticked: !client.auditJobs.some((job) => job.year === thisYear) } : undefined}
              tax={
                canOpenTax
                  ? {
                      ticks: ticks.map((form) => ({ value: form, label: TAX_FORM_LABELS[form] })),
                      groups: TAX_FORM_GROUPS.map((group) => ({
                        label: group.label,
                        options: group.forms.filter((form) => !ticks.includes(form)).map((form) => ({ value: form, label: formLabel(form) })),
                      })).filter((group) => group.options.length > 0),
                      ideas: OTHER_SERVICE_IDEAS,
                    }
                  : undefined
              }
              counts={
                canOpenAudit && client.services.includes("AUDIT")
                  ? COUNTS.map((count) => ({ value: count.kind, label: count.label, needed: client[count.flag] }))
                  : undefined
              }
              team={choice}
            />
            {canOpenTax && formCByItself && <p className="text-sm text-navy/70">Form C opens by itself once the audit is finalised.</p>}
            {!client.services.includes("TAX") && <p className="text-sm text-navy/70">To open tax jobs, tick the Tax service under Client details.</p>}
          </Card>
        </div>
      )}
      {!isAuditable(client) && client.auditJobs.length === 0 && !client.services.includes("TAX") && (
        <p className="text-sm text-navy/70">This client has no audit or tax service.</p>
      )}
      {!(canOpenAudit || canOpenTax) && <CountsCard client={client} editable={editable} />}
      <div id="remarks" className="scroll-mt-20">
        <Card title="Remark">
          <RemarkBlock
            clientId={client.id}
            latest={client.remarks[0] ?? null}
            asked={client.remarkRequests[0] ?? null}
            canAsk={canAskRemark(viewer, client)}
            canWrite={canWriteRemark(viewer, client)}
          />
        </Card>
      </div>
</div> },
          {
            key: "details",
            label: "Client details",
            content: (
              <>
{editable ? (
        <ClientForm
          action={updateClientAction.bind(null, client.id)}
          values={{
            ...client,
            incorporationDate: dateOnly(client.incorporationDate),
            signingPartnerIds,
            assignedStaffIds,
          }}
          people={people!}
          auditFirms={await auditFirmOptions(client.auditFirmId)}
          ownerLocked={!canChangeOwner(viewer)}
          leadsLocked={!canChangeClientLeads(viewer)}
          identityLocked={!canEditIdentity(viewer)}
          canEditPayment={canChangePaymentStatus(viewer)}
          submitLabel="Save changes"
        />
      ) : (
        <div id="people" className="scroll-mt-20">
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
          <Detail label="Person in charge" value={client.senior?.name} />
          <Detail label="Assigned staff" value={client.assignedStaff.map((row) => row.staff.name).join(", ")} />
          <Detail label="Services" value={client.services.map((service) => SERVICE_LABELS[service]).join(", ")} />
          <Detail label="Status" value={CLIENT_STATUS_LABELS[client.status]} />
          <Detail label="Payment status" value={PAYMENT_STATUS_LABELS[client.paymentStatus]} />
          <Detail label="Dormant" value={client.dormant ? "Yes" : "No"} />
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
        </div>
      )}
      <div className="mt-6 flex flex-col gap-6">
      <Card title="Form E (employer’s return)">
        <p className="mb-3 text-sm text-navy/80">
          Enter the E number and Form E is ours: its job opens by itself each year from 1 February (due 30 April). Choose
          &ldquo;Client does it&rdquo; if the company files its own.
        </p>
        <FormEFieldsForm
          action={setFormEFieldsAction.bind(null, client.id)}
          defaults={{ hasEmployees: client.hasEmployees, employerENo: client.employerENo ?? "", formEService: client.formEService ?? "" }}
        />
      </Card>
      <SsmCard client={client} role={viewer.role} />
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
      <details>
        <summary className="cursor-pointer text-sm font-semibold text-cobalt">Job history</summary>
        <div className="mt-3 flex flex-col gap-6">
      {(isAuditable(client) || client.auditJobs.length > 0) && (
        <div id="audit-jobs">
        <Card title="Audit jobs">
          {!isAuditable(client) && (
            <p className="mb-2 text-sm text-navy/70">Audit is turned off for this client. Past audit jobs are kept here for reference.</p>
          )}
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
        </Card>
        </div>
      )}

      {client.services.includes("TAX") && (
        <div id="tax-jobs" className="scroll-mt-20">
        <Card title="Tax jobs">
          {client.taxJobs.length === 0 && <p className="text-sm text-navy/70">No tax jobs yet.</p>}
          {client.taxJobs.length > 0 && (
            <DataTable>
              <thead>
                <tr>
                  <th>Year</th>
                  <th>Form</th>
                  <th>Stage</th>
                  <th>Submitted</th>
                  <th>Tax paid</th>
                </tr>
              </thead>
              <tbody>
                {client.taxJobs.map((job) => (
                  <Fragment key={job.id}>
                  <tr>
                    <td>{job.periodEnd.getUTCFullYear()}</td>
                    <td>
                      <Link href={`/tax-jobs/${job.id}`} className="font-medium text-navy underline">
                        {job.title ? `${TAX_FORM_LABELS[job.form]}: ${job.title}` : TAX_FORM_LABELS[job.form]}
                      </Link>
                    </td>
                    <td>
                      <StatusPill tone={job.stage === "DONE" ? "cobalt" : job.stage === "DOCS_IN" ? "muted" : "gold"}>
                        {/* MITRS has its own line below, so a finished job reads Done. */}
                        {job.stage === "DONE" ? "Done" : taxStageName(job.stage, job.form, client.entityType)}
                      </StatusPill>
                    </td>
                    <td className="whitespace-nowrap">{job.submittedOn ? formatDate(job.submittedOn) : "—"}</td>
                    <td className="whitespace-nowrap">{job.taxPaidOn ? formatDate(job.taxPaidOn) : "—"}</td>
                  </tr>
                  {/* MITRS is its own submission, listed once the form it follows is in. */}
                  {needsMitrs(job.form) && (job.stage === "FILED" || job.stage === "DONE") && (
                    <tr>
                      <td>{job.periodEnd.getUTCFullYear()}</td>
                      <td>
                        <Link href={`/tax-jobs/${job.id}#action`} className="font-medium text-navy underline">
                          MITRS
                        </Link>
                      </td>
                      <td>
                        <StatusPill tone={job.mitrsUploadedAt ? "cobalt" : "gold"}>{job.mitrsUploadedAt ? "Done" : "Not yet submitted"}</StatusPill>
                      </td>
                      <td className="whitespace-nowrap">{job.mitrsUploadedAt ? formatDate(job.mitrsUploadedAt) : "—"}</td>
                      <td>—</td>
                    </tr>
                  )}
                  </Fragment>
                ))}
              </tbody>
            </DataTable>
          )}
        </Card>
        </div>
      )}
        </div>
      </details>
      </div>
              </>
            ),
          },
          ...(canAdvanceLock(viewer, client, "BILLED")
            ? [{ key: "billing", label: "Budget & billing", content: <BillingTab viewer={viewer} client={client} /> }]
            : []),
        ]}
      />
    </div>
  );
}

export default function ClientPage({ params }: PageProps<"/clients/[id]">) {
  return (
    <PageShell title="Client" parent={{ label: "Master Listing", href: "/clients" }}>
      <Suspense fallback={null}>
        <ClientDetails params={params} />
      </Suspense>
    </PageShell>
  );
}
