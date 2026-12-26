import { activeTermWhere } from "@/lib/clients/manager-of";
import Link from "next/link";
import { isTaxJobFinished } from "@/lib/tax/forms";
import { DespatchFlag } from "@/components/despatch-flag";
import { despatchPending } from "@/lib/jobs/despatch-flag";
import type { ReactNode } from "react";
import { ClosureBadge } from "@/components/closure-badge";
import { StatusPill, primaryButtonClass } from "@/components/ui";
import type { Role } from "@/generated/prisma/enums";
import { daysSince } from "@/lib/checkin/activity";
import { CLIENT_STATUS_LABELS, ENTITY_TYPE_LABELS, PAYMENT_STATUS_LABELS, SERVICE_LABELS, formatFye } from "@/lib/clients/options";
import { updatedLabel } from "@/lib/clients/list";
import { canEditClient } from "@/lib/clients/permissions";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { formatDateTime, todayInMyt } from "@/lib/format";
import { daysInStageTone } from "@/lib/jobs/board";
import { DRAWER_TABS, DRAWER_TAB_LABELS, drawerHref, parseDrawer, type DrawerTab } from "@/lib/jobs/drawer";
import { canCreateAuditJob, isAuditable } from "@/lib/jobs/service";
import { formatDate } from "@/lib/deadlines";
import { TAX_STAGE_LABELS, daysUntil, dueTone } from "@/lib/tax/forms";
import { taxFormName } from "@/lib/tax/summary";
import { STAGES, STAGE_LABELS, stageLabel } from "@/lib/jobs/stages";
import { secretarialMaySeeClient } from "@/lib/clients/secretarial-access";
import { ROLE_LABELS, isSecretarialRole } from "@/lib/roles";
import { stageTone } from "@/lib/status-tones";
import { BILLABLE_CATEGORIES } from "@/lib/timecost/utilisation";
import { canViewTimesheetOf } from "@/lib/timesheet/visibility";

type RawSearch = Record<string, string | string[] | undefined>;

function Detail({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-navy/80">{label}</dt>
      <dd className="rounded-md bg-readonly px-2.5 py-1.5 text-sm text-navy">{value || "—"}</dd>
    </div>
  );
}

// The actions at the top: go to a job, or to the company page to open jobs or edit the client.
function DrawerActions({
  client,
  viewer,
}: {
  client: {
    id: string;
    entityType: string;
    services: string[];
    ownerId: string | null;
    managerId: string | null;
    partnerId: string | null;
    seniorId: string | null;
    assignedStaff: { staffId: string }[];
  };
  viewer: { id: string; role: Role };
}) {
  const opens = canCreateAuditJob(viewer, client) && (isAuditable(client) || client.services.includes("TAX"));
  const page = opens
    ? { href: `/open-jobs?client=${client.id}#open`, label: "Open jobs" }
    : canEditClient(viewer, client)
      ? { href: `/clients/${client.id}#people`, label: "Edit client" }
      : null;
  if (!page) return null;
  return (
    <div className="flex flex-wrap gap-3 border-b border-line px-5 py-3">
      <Link href={page.href} className={primaryButtonClass}>
        {page.label}
      </Link>
    </div>
  );
}

// "Client Progress & Details": a 560px slide-over opened by `?drawer=<client id>` on
// any page that includes it. It reads everything for the viewer; only the client's
// own team can advance the job (the same server check as the job page).
export async function ClientDrawer({
  basePath,
  searchParams,
}: {
  basePath: string;
  searchParams: Promise<RawSearch>;
}) {
  const raw = await searchParams;
  const parsed = parseDrawer(raw);
  if (!parsed) return null;
  const viewer = await requireStaff();
  // Secretarial read a company's details only: no progress, hours, payment or team.
  const secretarial = isSecretarialRole(viewer.role);
  const request = secretarial ? { ...parsed, tab: "details" as const } : parsed;
  const closeHref = drawerHref(basePath, raw, null);
  const here = (tab: DrawerTab, year?: number | null, periodEnd?: string | null) =>
    drawerHref(basePath, raw, { clientId: request.clientId, year: year ?? request.year, periodEnd: year === undefined || year === null ? request.periodEnd : periodEnd, tab });

  const client = await db.client.findUnique({
    where: { id: request.clientId },
    include: {
      owner: { select: { name: true } },
      manager: { select: { name: true } },
      jointManagers: { where: activeTermWhere(), include: { staff: { select: { name: true } } }, orderBy: { startsOn: "asc" } },
      partner: { select: { name: true } },
      senior: { select: { name: true } },
      secretarial: { select: { name: true } },
      auditFirm: { select: { name: true } },
      closureCase: { where: { withdrawnAt: null }, select: { type: true, stage: true } },
      taxJobs: {
        orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { periodEnd: "desc" }],
        select: { id: true, form: true, title: true, periodEnd: true, stage: true, dueDate: true, despatchedAt: true, noDespatch: true, createdAt: true, stageChanges: { orderBy: { at: "desc" }, take: 1, select: { at: true } } },
      },
      assignedStaff: { select: { staffId: true, staff: { select: { name: true, role: true } } } },
      signingPartners: { select: { partnerId: true, partner: { select: { name: true } } } },
      auditJobs: {
        orderBy: [{ year: "desc" }, { period: { endsOn: "desc" } }],
        include: {
          period: { select: { endsOn: true } },
          stageChanges: { orderBy: { at: "desc" }, include: { by: { select: { name: true } } } },
          checkIns: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
        },
      },
    },
  });

  const shell = (title: string, subtitle: string | null, body: ReactNode) => (
    <>
      <Link href={closeHref} aria-label="Close the drawer" className="fixed inset-0 z-30 bg-navy/30" />
      <aside
        aria-label="Client Progress & Details"
        className="fixed inset-y-0 right-0 z-40 flex w-[560px] max-w-full flex-col border-l border-line bg-white shadow-xl"
      >
        <header className="flex items-start justify-between gap-3 border-b border-line bg-navy px-5 py-4 text-white">
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="text-xs font-bold uppercase tracking-wider text-gold">Client Progress &amp; Details</p>
            <h2 className="truncate text-lg font-semibold">{title}</h2>
            {subtitle && <p className="text-xs text-white/80">{subtitle}</p>}
            {client?.closureCase && (
              <div className="pt-1">
                <ClosureBadge closure={client.closureCase} />
              </div>
            )}
          </div>
          <Link href={closeHref} aria-label="Close" className="rounded px-2 text-2xl leading-none text-white hover:text-gold">
            ×
          </Link>
        </header>
        {client && <DrawerActions client={client} viewer={viewer} />}
        {body}
      </aside>
    </>
  );

  if (!client || (secretarial && !(await secretarialMaySeeClient(client.id)))) {
    return shell("Client not found", null, <p className="p-5 text-sm text-navy/80">This client no longer exists.</p>);
  }

  const job = request.periodEnd
    ? client.auditJobs.find((candidate) => candidate.period?.endsOn.toISOString().slice(0, 10) === request.periodEnd)
    : request.year
      ? client.auditJobs.find((candidate) => candidate.year === request.year)
      : client.auditJobs[0];
  const now = new Date();

  const tabs = (
    <nav aria-label="Drawer tabs" className="flex border-b border-line bg-alabaster text-sm">
      {DRAWER_TABS.filter((tab) => !secretarial || tab === "details").map((tab) => (
        <Link
          key={tab}
          href={here(tab)}
          aria-current={request.tab === tab ? "page" : undefined}
          className={
            request.tab === tab
              ? "flex-1 border-b-2 border-cobalt bg-white px-3 py-2.5 text-center font-semibold text-cobalt"
              : "flex-1 px-3 py-2.5 text-center text-navy/80 hover:text-navy"
          }
        >
          {DRAWER_TAB_LABELS[tab]}
        </Link>
      ))}
    </nav>
  );
  const subtitle = `${ENTITY_TYPE_LABELS[client.entityType]} · FYE ${formatFye(client.fyeDay, client.fyeMonth)}`;

  // The client's tax jobs: the whole Progress tab for a client with no audit, and the
  // second half of it for one with an audit.
  const today = todayInMyt();
  const openTax = client.taxJobs.filter((row) => !isTaxJobFinished(row));
  const taxSection = (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold uppercase tracking-wider text-navy/80">Tax jobs</h3>
      {openTax.length === 0 ? (
        <p className="text-sm text-navy/80">
          No open tax jobs.
          {client.taxJobs.length > 0 && ` ${client.taxJobs.length} finished.`}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-md border border-line text-sm">
          {openTax.map((row) => {
            const days = row.dueDate ? daysUntil(row.dueDate.toISOString().slice(0, 10), today) : null;
            return (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <Link href={`/tax-jobs/${row.id}`} className="font-medium text-navy underline hover:text-cobalt">
                  {taxFormName(row)} · year end {formatDate(row.periodEnd)}
                </Link>
                <span className="flex flex-wrap items-center gap-2">
                  <StatusPill tone="muted">{TAX_STAGE_LABELS[row.stage]}</StatusPill>
                  {despatchPending({ kind: "tax", stage: row.stage, despatchedAt: row.despatchedAt, noDespatch: row.noDespatch, finishedAt: row.stageChanges[0]?.at ?? row.createdAt }) && <DespatchFlag />}
                  {row.dueDate && days !== null ? (
                    <StatusPill tone={dueTone(days)}>
                      {formatDate(row.dueDate)} · {days < 0 ? `${-days} days overdue` : `${days} days left`}
                    </StatusPill>
                  ) : (
                    <span className="text-xs text-navy/80">No due date</span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );

  // ---- Tab 1: progress and updates ----
  let progress: ReactNode = null;
  if (request.tab === "progress" && !isAuditable(client)) {
    progress = (
      <div className="flex flex-col gap-4 p-5">
        <p className="rounded-md border border-line bg-alabaster px-3 py-2 text-sm text-navy/80">
          This client has no audit. Only tax is done for it.
        </p>
        {taxSection}
      </div>
    );
  } else if (request.tab === "progress") {
    if (!job) {
      progress = (
        <div className="flex flex-col gap-3 p-5 text-sm text-navy">
          <p>No audit job has been started for this client yet.</p>
          {taxSection}
        </div>
      );
    } else {
      const lastChange = job.stageChanges[0];
      const stageSince = lastChange?.at ?? job.createdAt;
      const days = daysSince(stageSince, now);
      const currentIndex = job.stage ? STAGES.indexOf(job.stage) : -1;
      progress = (
        <div className="flex flex-col gap-5 p-5">
          {client.auditJobs.length > 1 && (
            <nav aria-label="Financial year" className="flex flex-wrap items-center gap-1 text-sm">
              <span className="mr-1 text-navy/80">FY:</span>
              {client.auditJobs.map((candidate) => (
                <Link
                  key={candidate.id}
                  href={here("progress", candidate.year, client.auditJobs.filter((other) => other.year === candidate.year).length > 1 ? candidate.period?.endsOn.toISOString().slice(0, 10) : null)}
                  aria-current={candidate.id === job.id ? "page" : undefined}
                  className={
                    candidate.id === job.id
                      ? "rounded-md bg-cobalt px-2.5 py-1 text-white"
                      : "rounded-md border border-line bg-white px-2.5 py-1 text-navy"
                  }
                >
                  {fyShort(candidate, client.auditJobs)}
                </Link>
              ))}
            </nav>
          )}

          <section className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill tone={stageTone(job.stage)}>{stageLabel(job.stage)}</StatusPill>
              <StatusPill tone={daysInStageTone(days)}>{days}d in stage</StatusPill>
              {despatchPending({ kind: "audit", stage: job.stage, despatchedAt: job.despatchedAt, noDespatch: job.noDespatch, finishedAt: stageSince }) && <DespatchFlag />}
            </div>
            <Link href={`/jobs/${job.id}`} className="self-start text-sm font-semibold text-cobalt underline">
            Audit job FY {fyShort(job, client.auditJobs)}
          </Link>
            <Link href={`/jobs/${job.id}#action`} className="self-start text-sm font-semibold text-cobalt underline">
              Go to Move stage
            </Link>
            <p className="text-xs text-navy/80">{updatedLabel(stageSince, lastChange?.by.name ?? null, now)}</p>
            <ol className="flex flex-col gap-1 text-sm">
              {STAGES.map((stage, index) => (
                <li
                  key={stage}
                  aria-current={index === currentIndex ? "step" : undefined}
                  className={
                    index < currentIndex
                      ? "text-cobalt"
                      : index === currentIndex
                        ? "font-semibold text-navy before:mr-2 before:content-['●']"
                        : "text-navy/80"
                  }
                >
                  {index < currentIndex && "✓ "}
                  {STAGE_LABELS[stage]}
                </li>
              ))}
            </ol>
          </section>

          {taxSection}
        </div>
      );
    }
  }

  // ---- Tab 2: client details and team ----
  const details =
    request.tab === "details" ? (
      <div className="flex flex-col gap-5 p-5">
        <dl className="grid grid-cols-2 gap-4">
          <Detail label="Entity type" value={ENTITY_TYPE_LABELS[client.entityType]} />
          <Detail label="Registration no." value={client.regNo} />
          <Detail label="TIN" value={client.tin} />
          <Detail label="FYE" value={formatFye(client.fyeDay, client.fyeMonth)} />
          <Detail label="Services" value={client.services.map((service) => SERVICE_LABELS[service]).join(", ")} />
          <Detail label="Status" value={client.dormant && client.status === "ACTIVE" ? "Dormant" : CLIENT_STATUS_LABELS[client.status]} />
          <Detail label="Payment status" value={PAYMENT_STATUS_LABELS[client.paymentStatus]} />
          <Detail label="Audit by" value={client.auditFirm?.name} />
          <Detail label="Secretarial" value={client.secretarial?.name} />
          <Detail label="Secretarial firm (not us)" value={client.secretarialFirm} />
        </dl>
        {!secretarial && (
        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-navy/80">Team</h3>
          <dl className="grid grid-cols-2 gap-4">
            <Detail label="Sourced by" value={client.owner?.name ?? "Not recorded"} />
            <Detail label="Manager" value={client.manager?.name} />
            <Detail label="Joint Manager" value={client.jointManagers.map((row) => row.staff.name).join(", ")} />
            <Detail label="Partner" value={client.partner?.name} />
            <Detail label="PIC" value={client.senior?.name} />
            <Detail label="Assigned staff" value={client.assignedStaff.map((row) => row.staff.name).join(", ")} />
            <Detail label="Signing partners" value={client.signingPartners.map((row) => row.partner.name).join(", ")} />
          </dl>
        </section>
        )}
        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-navy/80">Contact</h3>
          <dl className="grid grid-cols-2 gap-4">
            <Detail label="Contact name" value={client.contactName} />
            <Detail label="Phone" value={client.contactPhone} />
            <Detail label="Email" value={client.contactEmail} />
            <Detail label="Address" value={client.address} />
          </dl>
        </section>
      </div>
    ) : null;

  // ---- Tab 3: hours and handover log ----
  let hours: ReactNode = null;
  if (request.tab === "hours") {
    if (!job) {
      hours = <p className="p-5 text-sm text-navy/80">No audit job yet, so no hours or handovers.</p>;
    } else {
      const entries = await db.timesheetEntry.groupBy({
        by: ["staffId"],
        where: { jobId: job.id, category: { in: [...BILLABLE_CATEGORIES] } },
        _sum: { hours: true },
      });
      const people = await db.staff.findMany({
        where: { id: { in: entries.map((entry) => entry.staffId) } },
        select: { id: true, name: true, role: true },
      });
      const byId = new Map(people.map((person) => [person.id, person]));
      const rows = entries
        .map((entry) => ({ person: byId.get(entry.staffId)!, hours: Number(entry._sum.hours ?? 0) }))
        .sort((a, b) => b.hours - a.hours);
      const total = rows.reduce((sum, row) => sum + row.hours, 0);
      const visible = rows.filter((row) => canViewTimesheetOf(viewer, row.person));
      hours = (
        <div className="flex flex-col gap-5 p-5">
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-navy/80">
              Hours on FY {fyShort(job, client.auditJobs)} (Work and Overtime)
            </h3>
            <p className="text-2xl font-semibold text-navy">{total} h</p>
            {visible.length > 0 && (
              <ul className="flex flex-col divide-y divide-line rounded-md border border-line text-sm">
                {visible.map((row) => (
                  <li key={row.person.id} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span>
                      {row.person.name} <span className="text-xs text-navy/80">{ROLE_LABELS[row.person.role]}</span>
                    </span>
                    <span className="font-medium">{row.hours} h</span>
                  </li>
                ))}
              </ul>
            )}
            {visible.length < rows.length && (
              <p className="text-xs text-navy/80">Hours by other people are not shown to your role.</p>
            )}
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-navy/80">Handover log</h3>
            {job.stageChanges.length === 0 && <p className="text-sm text-navy/80">No stage changes yet.</p>}
            <ul className="flex flex-col gap-2">
              {job.stageChanges.map((change) => (
                <li key={change.id} className="rounded-md border border-line bg-alabaster p-3 text-sm">
                  <p className="text-xs text-navy/80">
                    {change.by.name} · {formatDateTime(change.at)} · {change.hours.toString()} h
                  </p>
                  <p className="pt-1 font-medium text-navy">
                    {stageLabel(change.fromStage)} → {stageLabel(change.toStage)}
                  </p>
                  <p className="whitespace-pre-wrap pt-1 text-navy">{change.progressNote}</p>
                  <p className="pt-1 text-xs text-navy/80">Next: {change.nextAction}</p>
                  {change.reviewNote && (
                    <p className="whitespace-pre-wrap pt-1 text-xs text-navy/80">Review: {change.reviewNote}</p>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </div>
      );
    }
  }

  return shell(
    client.name,
    subtitle,
    <>
      {tabs}
      <div className="flex-1 overflow-y-auto">
        {progress}
        {details}
        {hours}
      </div>
    </>,
  );
}

// The year, or the year with its year end when the company has two audits in that year.
function fyShort(job: { year: number; period?: { endsOn: Date } | null }, all: { year: number }[]) {
  const same = all.filter((other) => other.year === job.year).length > 1;
  return same && job.period ? `${job.year} (year end ${job.period.endsOn.toISOString().slice(0, 10).split("-").reverse().join("/")})` : String(job.year);
}
