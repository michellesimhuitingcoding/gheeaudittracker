import type { Metadata } from "next";
import { openTaxJobWhere, taxStageName } from "@/lib/tax/forms";
import type { EntityType, TaxForm, TaxStage } from "@/generated/prisma/enums";
import Link from "next/link";
import { Suspense } from "react";
import { ClientTable, type ClientRow } from "@/app/clients/client-table";
import { ClientDrawer } from "@/app/drawer/client-drawer";
import { PageShell } from "@/components/page-shell";
import { drawerHref } from "@/lib/jobs/drawer";
import {
  CLIENT_STATES,
  CLIENT_STATE_LABELS,
  JUMP_LETTERS,
  clientListWhere,
  parseClientListSearch,
  updatedLabel,
  withLetterStarts,
  type ClientListSearch,
  type Show,
} from "@/lib/clients/list";
import { canRemoveClient } from "@/lib/clients/remove";
import {
  ENTITY_TYPES,
  ENTITY_TYPE_LABELS,
  PAYMENT_STATUSES,
  PAYMENT_STATUS_LABELS,
  CLIENT_STATUS_LABELS,
  SERVICES,
  SERVICE_LABELS,
  formatFye,
} from "@/lib/clients/options";
import { canChangeClientLeads, canCreateClient, canEditClient, clientListFilter } from "@/lib/clients/permissions";
import { PICKER_GROUPS } from "@/lib/clients/staff-picker";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { isAuditable } from "@/lib/jobs/service";
import { stageLabel } from "@/lib/jobs/stages";
import { nextTaxDue } from "@/lib/tax/summary";
import { todayInMyt } from "@/lib/format";
import { backlogYears } from "@/lib/jobs/backlog";
import { MANAGER_ROLES, PIC_ROLES, isManagerRole, isOperationalRole } from "@/lib/roles";
import { clientStatusTone, paymentTone, stageTone } from "@/lib/status-tones";

export const metadata: Metadata = { title: "Master Listing" };

type RawSearch = Record<string, string | string[] | undefined>;

const selectClass = "rounded-md border border-line bg-white px-3 py-2 text-sm text-navy";

// A link to this page with some parameters changed (undefined removes one).
function pageHref(search: ClientListSearch, show: Show, changes: Partial<Record<string, string | undefined>> = {}) {
  const values: Record<string, string | undefined> = {
    q: search.q,
    entityType: search.entityType,
    service: search.service,
    state: search.state === "all" ? undefined : search.state,
    payment: search.payment,
    managerId: search.managerId,
    partnerId: search.partnerId,
    picId: search.picId,
    ownerId: search.ownerId,
    show,
    ...changes,
  };
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) if (value) params.set(key, value);
  return `/clients?${params.toString()}`;
}

function Choice({ href, current, children }: { href: string; current: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={
        current
          ? "rounded-md bg-cobalt px-3 py-1.5 text-white"
          : "rounded-md border border-line bg-white px-3 py-1.5 text-navy hover:border-cobalt"
      }
    >
      {children}
    </Link>
  );
}

function Select({
  name,
  label,
  value,
  options,
}: {
  name: string;
  label: string;
  value: string | undefined;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="flex flex-col gap-1 text-navy">
      {label}
      <select name={name} defaultValue={value ?? ""} className={selectClass}>
        <option value="">All</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

// The open tax job due soonest, with the stage it is at.
function taxCell(
  jobs: { form: TaxForm; title: string; dueDate: Date | null; stage: TaxStage }[],
  entityType: EntityType,
  today: string,
) {
  const next = nextTaxDue(jobs, today);
  if (!next) return null;
  const { job, ...cell } = next;
  return { ...cell, stage: taxStageName(job.stage, job.form, entityType) };
}

async function ClientList({ searchParams }: { searchParams: Promise<RawSearch> }) {
  const viewer = await requireStaff();
  const rawParams = await searchParams;
  const search = parseClientListSearch(rawParams);
  // Everyone sees every client, and starts on all of them.
  const hasOwnList = viewer.role === "PARTNER" || isManagerRole(viewer.role) || isOperationalRole(viewer.role);
  const requested = search.show ?? "all";
  const show: Show = requested === "mine" && !hasOwnList ? "all" : requested;
  const visible = (show === "mine" && clientListFilter(viewer, { mine: true })) || {};

  const [clients, unassignedCount, managers, partners, seniors, handlers, sourcers] = await Promise.all([
    db.client.findMany({
      where: clientListWhere(visible, { ...search, show, state: search.state === "removed" && !canRemoveClient(viewer.role) ? "all" : search.state }, { includeTin: true }),
      select: {
        id: true,
        name: true,
        entityType: true,
        regNo: true,
        fyeDay: true,
        fyeMonth: true,
        services: true,
        paymentStatus: true,
        status: true,
        dormant: true,
        closureCase: { where: { withdrawnAt: null }, select: { type: true, stage: true } },
        ownerId: true,
        managerId: true,
        partnerId: true,
        seniorId: true,
        assignedStaff: { select: { staffId: true, staff: { select: { name: true } } } },
        manager: { select: { name: true } },
        partner: { select: { name: true } },
        senior: { select: { name: true } },
        taxJobs: {
          where: openTaxJobWhere,
          select: { form: true, title: true, dueDate: true, stage: true },
        },
        auditJobs: {
          orderBy: { year: "desc" },
          select: {
            year: true,
            stage: true,
            createdAt: true,
            stageChanges: { orderBy: { at: "desc" }, take: 1, select: { at: true, by: { select: { name: true } } } },
          },
        },
      },
    }),
    db.client.count({ where: { managerId: null, removedAt: null } }),
    db.staff.findMany({
      where: { role: { in: [...MANAGER_ROLES] }, active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    db.staff.findMany({ where: { role: "PARTNER", active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.staff.findMany({
      where: { role: { in: [...PIC_ROLES] }, active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    db.staff.findMany({
      where: { role: { in: PICKER_GROUPS.map((group) => group.role) }, active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    // Only people who have brought a client in.
    db.staff.findMany({ where: { ownedClients: { some: {} } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  const now = new Date();
  const today = todayInMyt();
  const shown =
    search.state === "backlog" ? clients.filter((client) => backlogYears(client, client.auditJobs, today).length > 0) : clients;
  const rows: ClientRow[] = withLetterStarts(shown).map((client) => {
    const job = client.auditJobs[0];
    const change = job?.stageChanges[0];
    const dormant = client.dormant;
    return {
      id: client.id,
      name: client.name,
      startsLetter: client.startsLetter,
      closure: client.closureCase,
      dormant,
      backlog: client.closureCase ? [] : backlogYears(client, client.auditJobs, today),
      drawerHref: drawerHref("/clients", rawParams, { clientId: client.id }),
      entity: ENTITY_TYPE_LABELS[client.entityType],
      regNo: client.regNo,
      fye: formatFye(client.fyeDay, client.fyeMonth),
      auditApplies: isAuditable(client),
      tax: taxCell(client.taxJobs, client.entityType, today),
      audit:
        job
          ? {
              label: stageLabel(job.stage),
              tone: stageTone(job.stage),
              updated: updatedLabel(change?.at ?? job.createdAt, change?.by.name ?? null, now),
            }
          : null,
      manager: client.manager?.name ?? null,
      partner: client.partner?.name ?? null,
      senior: client.senior?.name ?? null,
      assigned: client.assignedStaff.map((row) => row.staff.name).filter((name) => name !== client.senior?.name),
      services: client.services.map((service) => SERVICE_LABELS[service]).join(", "),
      payment: { label: PAYMENT_STATUS_LABELS[client.paymentStatus], tone: paymentTone(client.paymentStatus) },
      status: {
        label: client.closureCase
          ? CLIENT_STATE_LABELS[client.closureCase.type === "STRIKE_OFF" ? "strike-off" : "winding-up"]
          : client.status === "ACTIVE" && dormant
            ? "Dormant"
            : CLIENT_STATUS_LABELS[client.status],
        tone: client.closureCase || (client.status === "ACTIVE" && dormant) ? "muted" : clientStatusTone(client.status),
      },
      editable: canEditClient(viewer, client),
    };
  });

  const letters = new Set(rows.map((row) => row.startsLetter).filter(Boolean));
  const shows: { show: Show; label: string }[] = [
    { show: "all", label: "All Clients" },
    ...(hasOwnList ? [{ show: "mine" as const, label: "My Clients" }] : []),
    { show: "unassigned", label: `No Manager yet (${unassignedCount})` },
  ];
  const personOptions = (people: { id: string; name: string }[]) => people.map((p) => ({ value: p.id, label: p.name }));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-4">
        {canCreateClient(viewer) && (
          <Link href="/clients/new" className="rounded-md bg-cobalt px-5 py-2 text-sm font-semibold text-white hover:bg-navy">
            Add client
          </Link>
        )}
        <nav aria-label="Show" className="flex items-center gap-1 text-sm">
          <span className="mr-1 text-navy/70">Show:</span>
          {shows.map((option) => (
            <Choice key={option.show} href={pageHref(search, option.show)} current={show === option.show}>
              {option.label}
            </Choice>
          ))}
        </nav>
      </div>

      <nav aria-label="Service" className="flex flex-wrap items-center gap-1 text-sm">
        <span className="mr-1 text-navy/70">Service:</span>
        <Choice href={pageHref(search, show, { service: undefined })} current={!search.service}>
          All
        </Choice>
        {SERVICES.map((service) => (
          <Choice key={service} href={pageHref(search, show, { service })} current={search.service === service}>
            {SERVICE_LABELS[service]}
          </Choice>
        ))}
      </nav>
      <nav aria-label="Status" className="flex flex-wrap items-center gap-1 text-sm">
        <span className="mr-1 text-navy/70">Status:</span>
        {CLIENT_STATES.filter((state) => state !== "removed" || canRemoveClient(viewer.role)).map((state) => (
          <Choice
            key={state}
            href={pageHref(search, show, { state: state === "all" ? undefined : state })}
            current={search.state === state}
          >
            {CLIENT_STATE_LABELS[state]}
          </Choice>
        ))}
      </nav>

      <form className="flex flex-wrap items-end gap-3 text-sm">
        <input type="hidden" name="show" value={show} />
        {search.service && <input type="hidden" name="service" value={search.service} />}
        {search.state !== "all" && <input type="hidden" name="state" value={search.state} />}
        <label className="flex flex-col gap-1 text-navy">
          Search
          <input
            name="q"
            defaultValue={search.q ?? ""}
            placeholder="Name, reg. no. or TIN"
            className={selectClass}
          />
        </label>
        <details
          open={Boolean(search.entityType || search.managerId || search.partnerId || search.picId || search.ownerId || search.payment)}
          className="order-last w-full"
        >
          <summary className="cursor-pointer font-medium text-cobalt">More filters</summary>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <Select
              name="entityType"
              label="Entity"
              value={search.entityType}
              options={ENTITY_TYPES.map((type) => ({ value: type, label: ENTITY_TYPE_LABELS[type] }))}
            />
            <Select name="managerId" label="Manager" value={search.managerId} options={personOptions(managers)} />
            <Select name="partnerId" label="Partner" value={search.partnerId} options={personOptions(partners)} />
            <Select name="picId" label="PIC / assisting" value={search.picId} options={personOptions(handlers)} />
            <Select
              name="payment"
              label="Payment"
              value={search.payment}
              options={PAYMENT_STATUSES.map((status) => ({ value: status, label: PAYMENT_STATUS_LABELS[status] }))}
            />
            <Select name="ownerId" label="Sourced by" value={search.ownerId} options={personOptions(sourcers)} />
          </div>
        </details>
        <button type="submit" className="rounded-md bg-cobalt px-5 py-2 font-semibold text-white hover:bg-navy">
          Apply
        </button>
        <Link
          href={pageHref({ state: search.state, service: search.service }, show)}
          className="py-2 text-navy/70 underline"
        >
          Clear
        </Link>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-navy/70">
          {rows.length} {rows.length === 1 ? "client" : "clients"}
        </p>
        <nav aria-label="Jump to letter" className="flex flex-wrap gap-0.5 text-xs font-semibold">
          {JUMP_LETTERS.map((letter) =>
            letters.has(letter) ? (
              <a
                key={letter}
                href={`#letter-${letter === "#" ? "other" : letter}`}
                className="rounded px-1.5 py-1 text-cobalt hover:bg-cobalt hover:text-white"
              >
                {letter}
              </a>
            ) : (
              <span key={letter} className="px-1.5 py-1 text-navy/30">
                {letter}
              </span>
            ),
          )}
        </nav>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-navy/70">No clients match.</p>
      ) : (
        <ClientTable
          rows={rows}
          showPayment
          managers={managers}
          seniors={seniors}
          canChangeManager={canChangeClientLeads(viewer)}
        />
      )}
    </div>
  );
}

export default function ClientsPage({ searchParams }: PageProps<"/clients">) {
  return (
    <PageShell title="Master Listing">
      <Suspense fallback={null}>
        <ClientList searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={null}>
        <ClientDrawer basePath="/clients" searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}
