import { ambiguousYears, fyLabel } from "@/lib/periods/label";
import { TimesheetLockButton } from "../../jobs/job-forms";
import { changePaymentStatusAction, setClientRemovedAction } from "../actions";
import { PaymentStatusForm } from "./payment-form";
import { canRemoveClient } from "@/lib/clients/remove";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment, Suspense } from "react";
import { ActivityBadge } from "@/components/activity-badge";
import { PageShell } from "@/components/page-shell";
import { Card, DataTable, StatusPill, ViewOnly } from "@/components/ui";
import { lastActivity } from "@/lib/checkin/activity";
import {
  CLIENT_STATUS_LABELS,
  ENTITY_TYPE_LABELS,
  PAYMENT_STATUSES,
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
  secretarialSeesJob,
} from "@/lib/clients/permissions";
import { ManagersCardBody } from "./managers-card";
import { ServiceTeamsCardBody } from "./service-teams-card";
import { LodgementCard } from "./lodgement-card";
import { returnToSharedAction, setServiceTeamAction } from "./service-team-actions";
import { MAY_SET_SERVICE_TEAMS, serviceTeamsOverview } from "@/lib/teams/service-team";
import { PIC_ROLES, isManagerRole as isMgrRole } from "@/lib/roles";
import { FeesSection, SalesSection } from "./commercial-card";
import { PeriodsCardBody } from "./periods-card";
import { canConfirmPeriod, periodsOf } from "@/lib/periods/service";
import { loadCommercial } from "@/lib/commercial/card";
import { defaultPeriod, twelveMonthsTo } from "@/lib/commercial/defaults";
import { activeTermWhere, withJoint } from "@/lib/clients/manager-of";
import { loadManagerCard } from "@/lib/clients/manager-card";
import { addJointManagerAction, endJointManagerAction, confirmPeriodAction, correctPeriodAction, recordSalesAction, reviseFeeAction } from "../actions";
import { BookkeepingCard } from "./bookkeeping-card";
import { SsmCard } from "./client-batch";
import { PaymentHistory } from "./payment-history";
import { auditFirmOptions } from "@/lib/audit-firms/service";
import { clientPeopleOptions } from "@/lib/clients/queries";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/deadlines";
import { formatDateTime, todayInMyt } from "@/lib/format";
import { stageLabel } from "@/lib/jobs/stages";
import { isAuditable } from "@/lib/jobs/service";
import { stageTone } from "@/lib/status-tones";
import { setFormEFieldsAction } from "../../tax-jobs/actions";
import { FormEFieldsForm } from "../../tax-jobs/tax-forms";
import { TAX_FORM_LABELS, needsMitrs, taxStageName } from "@/lib/tax/forms";
import { secretarialMaySeeClient } from "@/lib/clients/secretarial-access";
import { isManagerRole, isSecretarialRole } from "@/lib/roles";
import { canAskRemark, canWriteRemark } from "@/lib/remarks/service";
import { RemarkBlock, remarkInclude } from "../../remarks/remark-block";
import {
  addExternalAuditorAction,
  removeExternalAuditorAction,
  updateClientAction,
  updateExternalAuditorAction,
} from "../actions";
import { ClientForm } from "../client-form";
import { ClientTabs } from "./client-tabs";
import { AddExternalAuditor, ExternalAuditorRow } from "../external-auditors";

export const metadata: Metadata = { title: "Client" };

const dateOnly = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);

function Detail({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="flex flex-col">
      <dt className="text-xs text-navy/80">{label}</dt>
      <dd className="rounded-md bg-readonly px-2.5 py-1.5 text-navy">{value || "—"}</dd>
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
      jointManagers: { where: activeTermWhere(), include: { staff: { select: { name: true } } }, orderBy: { startsOn: "asc" } },
      partner: { select: { name: true } },
      senior: { select: { name: true } },
      secretarial: { select: { name: true } },
      auditFirm: { select: { name: true } },
      signingPartners: { include: { partner: { select: { name: true } } } },
      assignedStaff: { include: { staff: { select: { name: true } } } },
      externalAuditors: { orderBy: { createdAt: "asc" } },
      ...remarkInclude,
      taxJobs: { orderBy: [{ periodEnd: "desc" }, { form: "asc" }], select: { id: true, form: true, title: true, periodEnd: true, stage: true, dueDate: true, submittedOn: true, taxPaidOn: true, mitrsUploadedAt: true } },
      auditJobs: {
        orderBy: [{ year: "desc" }, { period: { endsOn: "desc" } }],
        select: {
          id: true,
          year: true,
          clientId: true,
          period: { select: { endsOn: true } },
          stage: true,
          createdAt: true,
          checkIns: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
          stageChanges: { orderBy: { at: "desc" }, take: 1, select: { at: true } },
        },
      },
    },
  });
  if (!client) notFound();
  if (isSecretarialRole(viewer.role) && !(await secretarialMaySeeClient(client.id))) notFound();
  const ambiguous = await ambiguousYears();
  const assignedStaffIds = client.assignedStaff.map((row) => row.staffId);
  // The standing team only, for the form: people kept on for an older unfinished job are not saved as part of it.
  const standingStaffIds = client.assignedStaff.filter((row) => !row.retainedForPeriodId).map((row) => row.staffId);
  const olderJobStaff = client.assignedStaff.filter((row) => row.retainedForPeriodId).map((row) => row.staff.name);
  // Everyone sees every client in full, read-only. Only the client's team works on its jobs.

  // Secretarial read a company's details for their filings, and nothing of its jobs, notes, payment or progress.
  if (isSecretarialRole(viewer.role)) {
    return (
      <div className="flex max-w-5xl flex-col gap-6">
        <div className="flex flex-col gap-1">
          <h2 className="text-xl font-semibold text-navy">{client.name}</h2>
          <p className="text-sm text-navy/80">
            {[ENTITY_TYPE_LABELS[client.entityType], client.regNo, `FYE ${formatFye(client.fyeDay, client.fyeMonth)}`].filter(Boolean).join(" · ")}
          </p>
        </div>
        <Card title="Client details">
          <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <Detail label="Entity type" value={ENTITY_TYPE_LABELS[client.entityType]} />
            <Detail label="Registration no." value={client.regNo} />
            <Detail label="TIN" value={client.tin} />
            <Detail label="FYE" value={formatFye(client.fyeDay, client.fyeMonth)} />
            <Detail label="Incorporation date" value={dateOnly(client.incorporationDate)} />
            <Detail label="Contact name" value={client.contactName} />
            <Detail label="Contact phone" value={client.contactPhone} />
            <Detail label="Contact email" value={client.contactEmail} />
            <Detail label="Address" value={client.address} />
          </dl>
          <ViewOnly>View only. You can read these details but not change them.</ViewOnly>
        </Card>
        <LodgementCard viewer={viewer} clientId={client.id} entityType={client.entityType} />
        {client.auditJobs.some((job) => secretarialSeesJob(job.stage)) && (
          <Card title="Audit jobs for Secretarial">
            <ul className="flex flex-col gap-1 text-sm">
              {client.auditJobs
                .filter((job) => secretarialSeesJob(job.stage))
                .map((job) => (
                  <li key={job.id}>
                    <Link href={`/jobs/${job.id}`} className="font-medium text-navy underline hover:text-cobalt">
                      Audit {fyLabel(job, ambiguous)}
                    </Link>{" "}
                    · {stageLabel(job.stage)}
                  </li>
                ))}
            </ul>
          </Card>
        )}
      </div>
    );
  }

  const lastChange = await db.auditLog.findFirst({
    where: { entityType: "Client", entityId: client.id },
    orderBy: [{ at: "desc" }, { id: "desc" }],
    select: { at: true, actor: { select: { name: true } } },
  });
  const signingPartnerIds = client.signingPartners.map((row) => row.partnerId);
  const editable = canEditClient(viewer, client);
  const managerCard = await loadManagerCard(viewer, client);
  const endActions = Object.fromEntries(managerCard.terms.filter((term) => term.state !== "ended").map((term) => [term.staffId, endJointManagerAction.bind(null, client.id, term.staffId)]));
  const commercial = await loadCommercial(viewer, { ...withJoint(client), assignedStaffIds });
  const periods = await periodsOf(client.id);
  const serviceTeams = await serviceTeamsOverview(client.id);
  const canSetServiceTeams = MAY_SET_SERVICE_TEAMS.includes(viewer.role);
  const teamPeople = canSetServiceTeams
    ? await db.staff.findMany({ where: { active: true }, select: { id: true, name: true, role: true }, orderBy: { name: "asc" } })
    : [];
  const sharedTeam = {
    partner: client.partner?.name ?? null,
    manager: client.manager?.name ?? null,
    joint: client.jointManagers.map((row) => row.staff.name),
    pic: client.senior?.name ?? null,
    assisting: client.assignedStaff.filter((row) => !row.retainedForPeriodId).map((row) => row.staff.name),
  };

  const canConfirmPeriods = await canConfirmPeriod(viewer, client.id);
  // Pre-fill the sales form with the company's most recently ended recorded period (its real start when known), else the usual twelve months.
  const lastPeriod = periods.find((row) => row.endsOn <= todayInMyt());
  const period = lastPeriod ? { start: lastPeriod.startsOn ?? twelveMonthsTo(lastPeriod.endsOn), end: lastPeriod.endsOn } : defaultPeriod(client.fyeDay, client.fyeMonth);
  const people = editable ? await clientPeopleOptions({ ...client, signingPartnerIds, assignedStaffIds: standingStaffIds }) : null;
  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <ClientTabs
        above={
          <>
      <div className="flex flex-col gap-1">
        <h2 className="text-xl font-semibold text-navy">{client.name}</h2>
        <p className="text-sm text-navy/80">
          {[ENTITY_TYPE_LABELS[client.entityType], client.regNo, `FYE ${formatFye(client.fyeDay, client.fyeMonth)}`, client.dormant && client.status === "ACTIVE" ? "Dormant" : CLIENT_STATUS_LABELS[client.status]]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <p className="text-sm text-navy/80">
          Manager: {client.manager?.name ?? "—"}
          {client.jointManagers.length > 0 && ` (joint: ${client.jointManagers.map((row) => row.staff.name).join(", ")})`} · Partner: {client.partner?.name ?? "—"} · Person in charge: {client.senior?.name ?? "—"}
        </p>
      </div>
      {lastChange && (
        <p className="text-sm text-navy/80">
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
      {!isAuditable(client) && client.auditJobs.length === 0 && !client.services.includes("TAX") && (

        <p className="text-sm text-navy/80">This client has no audit or tax service.</p>

      )}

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
            assignedStaffIds: standingStaffIds,
          }}
          people={people!}
          olderJobStaff={olderJobStaff}
          auditFirms={await auditFirmOptions(client.auditFirmId)}
          ownerLocked={!canChangeOwner(viewer)}
          leadsLocked={!canChangeClientLeads(viewer)}
          identityLocked={!canEditIdentity(viewer)}
          canEditPayment={canChangePaymentStatus(viewer)}
          submitLabel="Save changes"
        />
      ) : (
        <div id="people" className="scroll-mt-20">
        {canChangePaymentStatus(viewer) && (
          <div className="mb-4">
            <Card title="Payment status">
              <PaymentStatusForm
                action={changePaymentStatusAction.bind(null, client.id)}
                current={client.paymentStatus}
                options={PAYMENT_STATUSES.map((status) => ({ value: status, label: PAYMENT_STATUS_LABELS[status] }))}
              />
            </Card>
          </div>
        )}
        <Card title="Client details">
          <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <Detail label="Entity type" value={ENTITY_TYPE_LABELS[client.entityType]} />
          <Detail label="Registration no." value={client.regNo} />
          <Detail label="TIN" value={client.tin} />
          <Detail label="FYE" value={formatFye(client.fyeDay, client.fyeMonth)} />
          <Detail label="Incorporation date" value={dateOnly(client.incorporationDate)} />
          <Detail label="Sourced by" value={client.owner?.name ?? "Not recorded"} />
          <Detail label="Manager" value={client.manager?.name} />
          <Detail label="Partner" value={client.partner?.name} />
          <Detail label="Person in charge" value={client.senior?.name} />
          <Detail label="Secretarial" value={client.secretarial?.name} />
          <Detail label="Secretarial firm (not us)" value={client.secretarialFirm} />
          <Detail label="Assigned staff" value={client.assignedStaff.filter((row) => !row.retainedForPeriodId).map((row) => row.staff.name).join(", ")} />
          {olderJobStaff.length > 0 && <Detail label="Still working an older job" value={olderJobStaff.join(", ")} />}
          <Detail label="Services" value={client.services.map((service) => SERVICE_LABELS[service]).join(", ")} />
          <Detail label="Status" value={CLIENT_STATUS_LABELS[client.status]} />
          <Detail label="Payment status" value={PAYMENT_STATUS_LABELS[client.paymentStatus]} />
          <PaymentHistory clientId={client.id} />
          <Detail label="Dormant" value={client.dormant ? "Yes" : "No"} />
          <Detail label="Investment holding" value={client.investmentHolding === null ? "Not recorded" : client.investmentHolding ? "Yes" : "No"} />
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
      <div id="managers" className="scroll-mt-20">
        <Card title="Managers">
          <ManagersCardBody card={managerCard} today={todayInMyt()} addAction={addJointManagerAction.bind(null, client.id)} endActions={endActions} />
        </Card>
      </div>
      <div id="service-teams" className="scroll-mt-20">
        <Card title="Audit and Tax teams">
          <ServiceTeamsCardBody
            data={{ ...serviceTeams, shared: { ...sharedTeam, manager: sharedTeam.manager } }}
            canSet={canSetServiceTeams}
            today={todayInMyt()}
            people={{
              partners: teamPeople.filter((p) => p.role === "PARTNER"),
              managers: teamPeople.filter((p) => isMgrRole(p.role)),
              staff: teamPeople.filter((p) => PIC_ROLES.includes(p.role) || p.role === "AUDIT_ADMINISTRATIVE"),
            }}
            setAction={setServiceTeamAction.bind(null, client.id)}
            clearAction={returnToSharedAction.bind(null, client.id)}
          />
        </Card>
      </div>
      <LodgementCard viewer={viewer} clientId={client.id} entityType={client.entityType} />
      <div id="periods" className="scroll-mt-20">
        <Card title="Financial periods">
          <PeriodsCardBody rows={periods} canCorrect={canConfirmPeriods} showJobs={!isSecretarialRole(viewer.role)} confirm={confirmPeriodAction} correct={correctPeriodAction} />
        </Card>
      </div>
      {(commercial.canViewSales || commercial.canViewFees) && (
        <div id="commercial" className="scroll-mt-20">
          <Card title="Annual sales and fees">
            <div className="flex flex-col gap-5">
              {commercial.canViewSales && (
                <section className="flex flex-col gap-2">
                  <h3 className="text-sm font-semibold text-navy">Annual sales</h3>
                  <SalesSection card={commercial} action={recordSalesAction.bind(null, client.id)} defaults={period} />
                </section>
              )}
              {commercial.canViewFees && (
                <section className="flex flex-col gap-2">
                  <h3 className="text-sm font-semibold text-navy">Agreed annual fees</h3>
                  <FeesSection card={commercial} action={reviseFeeAction.bind(null, client.id)} defaultEnd={period.end} />
                </section>
              )}
            </div>
          </Card>
        </div>
      )}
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
      <BookkeepingCard client={client} viewer={viewer} />
      <SsmCard client={client} role={viewer.role} />
      <Card title="External auditors">
        {client.externalAuditors.length === 0 && <p className="text-sm text-navy/80">None recorded.</p>}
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
            <p className="mb-2 text-sm text-navy/80">Audit is turned off for this client. Past audit jobs are kept here for reference.</p>
          )}
          {client.auditJobs.length === 0 && <p className="text-sm text-navy/80">No audit jobs yet.</p>}
          <ul className="flex flex-col divide-y divide-line text-sm">
            {client.auditJobs.map((job) => (
              <li key={job.id} className="flex flex-wrap items-center gap-2 py-2">
                <Link href={`/jobs/${job.id}`} className="font-medium text-navy underline">
                  {fyLabel(job, ambiguous)}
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
          {client.taxJobs.length === 0 && <p className="text-sm text-navy/80">No tax jobs yet.</p>}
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
