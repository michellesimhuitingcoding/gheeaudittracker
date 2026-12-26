import { JOINT_NAMED, managerLabel } from "@/lib/clients/manager-of";
import type { Metadata } from "next";
import { openTaxJobWhere, taxStageName } from "@/lib/tax/forms";
import type { EntityType, TaxForm, TaxStage } from "@/generated/prisma/enums";
import Link from "next/link";
import { Suspense } from "react";
import { ClientTable, type ClientRow } from "@/app/clients/client-table";
import { FilterForm } from "@/app/clients/filter-form";
import { ClientDrawer } from "@/app/drawer/client-drawer";
import { PageShell } from "@/components/page-shell";
import { drawerHref } from "@/lib/jobs/drawer";
import {
  CLIENT_STATES,
  CLIENT_STATE_LABELS,
  JUMP_LETTERS,
  clientListWhere,
  letterOf,
  parseClientListSearch,
  updatedLabel,
  withLetterStarts,
  NO_MANAGER,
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
  MONTHS,
} from "@/lib/clients/options";
import { canCreateClient } from "@/lib/clients/permissions";
import { PICKER_GROUPS } from "@/lib/clients/staff-picker";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { isAuditable } from "@/lib/jobs/service";
import { stageLabel } from "@/lib/jobs/stages";
import { nextTaxDue } from "@/lib/tax/summary";
import { todayInMyt } from "@/lib/format";
import { backlogYears } from "@/lib/jobs/backlog";
import { MANAGER_ROLES, isSecretarialRole } from "@/lib/roles";
import { clientStatusTone, paymentTone, stageTone } from "@/lib/status-tones";

export const metadata: Metadata = { title: "Master Listing" };

type RawSearch = Record<string, string | string[] | undefined>;

const selectClass = "rounded-md border border-line bg-white px-3 py-2 text-sm text-navy";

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
  const parsed = parseClientListSearch(rawParams);
  // Approved access rule (22/12/2026): Secretarial and Secretarial Assistant read company details, the Payment status and the Sourced-by name, read-only. They may filter by Manager and PIC. No payment filter, no Partner or Sourced-by filter, no financial amounts, and no editing.
  const secretarial = isSecretarialRole(viewer.role);
  const search = secretarial
    ? { ...parsed, payment: undefined, partnerId: undefined, ownerId: undefined, state: parsed.state === "backlog" ? "all" as const : parsed.state }
    : parsed;
  // Everyone sees every client, and starts on all of them. Secretarial read every company's ordinary details too, and nothing of its jobs, notes or payment.
  const removedHidden = search.state === "removed" && !canRemoveClient(viewer.role);

  const [clients, managers, partners, handlers, sourcers] = await Promise.all([
    db.client.findMany({
      where: clientListWhere({}, removedHidden ? { ...search, state: "all" } : search, { includeTin: true }),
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
        jointManagers: JOINT_NAMED,
        partner: { select: { name: true } },
        senior: { select: { name: true } },
        owner: { select: { name: true } },
        taxJobs: {
          where: openTaxJobWhere,
          select: { form: true, title: true, dueDate: true, stage: true },
        },
        auditJobs: {
          orderBy: [{ period: { endsOn: "desc" } }, { year: "desc" }],
          select: {
            year: true,
            period: { select: { endsOn: true } },
            stage: true,
            createdAt: true,
            stageChanges: { orderBy: { at: "desc" }, take: 1, select: { at: true, by: { select: { name: true } } } },
          },
        },
      },
    }),
    db.staff.findMany({
      where: { role: { in: [...MANAGER_ROLES] }, active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    db.staff.findMany({ where: { role: "PARTNER", active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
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
  const shown = clients.filter(
    (client) =>
      (!search.letter || letterOf(client.name) === search.letter) &&
      (search.state !== "backlog" || backlogYears(client, client.auditJobs.map((row) => ({ ...row, endsOn: row.period?.endsOn.toISOString().slice(0, 10) })), today).length > 0),
  );
  const rows: ClientRow[] = withLetterStarts(shown).map((client) => {
    const job = client.auditJobs[0];
    const change = job?.stageChanges[0];
    const dormant = client.dormant;
    const row: ClientRow = {
      id: client.id,
      name: client.name,
      startsLetter: client.startsLetter,
      closure: client.closureCase,
      dormant,
      backlog: client.closureCase ? [] : backlogYears(client, client.auditJobs.map((row) => ({ ...row, endsOn: row.period?.endsOn.toISOString().slice(0, 10) })), today),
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
      manager: managerLabel(client.manager?.name, client.jointManagers),
      partner: client.partner?.name ?? null,
      senior: client.senior?.name ?? null,
      sourcedBy: client.owner?.name ?? "Not recorded",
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
    };
    return secretarial
      ? { ...row, backlog: [], tax: null, audit: null, manager: null, partner: null, senior: null, assigned: [] }
      : row;
  });

  // The same filters with another letter, or none.
  const letterHref = (letter?: string) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries({ ...search, state: search.state === "all" ? undefined : search.state, letter })) {
      if (value) params.set(key, value);
    }
    return `/clients?${params.toString()}`;
  };
  const personOptions = (people: { id: string; name: string }[]) => people.map((p) => ({ value: p.id, label: p.name }));

  const moreInUse = [search.service, search.entityType, search.managerId, search.partnerId, search.picId, search.ownerId, search.payment, search.fyeMonth].some(Boolean);

  return (
    <div className="flex flex-col gap-4">
      {canCreateClient(viewer) && (
        <Link href="/clients/new" className="self-start rounded-md bg-cobalt px-5 py-2 text-sm font-semibold text-white hover:bg-navy">
          Add client
        </Link>
      )}

      {/* The key puts the boxes back to the address after Clear. */}
      <FilterForm key={JSON.stringify(search)}>
        <label className="flex flex-col gap-1 text-navy">
          Search
          <input
            name="q"
            defaultValue={search.q ?? ""}
            placeholder="Name, reg. no. or TIN, then Enter"
            className={selectClass}
          />
        </label>
        <Select
          name="state"
          label="Status"
          value={search.state === "all" ? undefined : search.state}
          options={CLIENT_STATES.filter((state) => state !== "all" && (state !== "removed" || canRemoveClient(viewer.role))).map((state) => ({
            value: state,
            label: CLIENT_STATE_LABELS[state],
          }))}
        />
        <details open={moreInUse} className="order-last w-full">
          <summary className="cursor-pointer font-medium text-cobalt">More filters</summary>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <Select name="fyeMonth" label="Year end" value={search.fyeMonth} options={MONTHS.map((month, index) => ({ value: String(index + 1), label: month }))} />
            <Select
              name="service"
              label="Service"
              value={search.service}
              options={SERVICES.map((service) => ({ value: service, label: SERVICE_LABELS[service] }))}
            />
            <Select
              name="entityType"
              label="Entity"
              value={search.entityType}
              options={ENTITY_TYPES.map((type) => ({ value: type, label: ENTITY_TYPE_LABELS[type] }))}
            />
            <Select
              name="managerId"
              label="Manager"
              value={search.managerId}
              options={[{ value: NO_MANAGER, label: "No Manager yet" }, ...personOptions(managers)]}
            />
            {!secretarial && (
              <>
            <Select name="partnerId" label="Partner" value={search.partnerId} options={personOptions(partners)} />
            </>
            )}
            <Select name="picId" label="PIC / assisting" value={search.picId} options={personOptions(handlers)} />
            {!secretarial && (
              <>
            <Select
              name="payment"
              label="Payment"
              value={search.payment}
              options={PAYMENT_STATUSES.map((status) => ({ value: status, label: PAYMENT_STATUS_LABELS[status] }))}
            />
            <Select name="ownerId" label="Sourced by" value={search.ownerId} options={personOptions(sourcers)} />
              </>
            )}
          </div>
        </details>
        <Link href="/clients" className="py-2 text-navy/80 underline">
          Clear
        </Link>
      </FilterForm>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-navy/80">
          {rows.length} {rows.length === 1 ? "client" : "clients"}
        </p>
        <nav aria-label="Filter by first letter" className="flex flex-wrap gap-0.5 text-xs font-semibold">
          {[undefined, ...JUMP_LETTERS].map((letter) => (
            <Link
              key={letter ?? "all"}
              href={letterHref(letter)}
              aria-current={search.letter === letter ? "page" : undefined}
              className={`rounded px-1.5 py-1 ${search.letter === letter ? "bg-cobalt text-white" : "text-cobalt hover:bg-cobalt hover:text-white"}`}
            >
              {letter ?? "All"}
            </Link>
          ))}
        </nav>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-navy/80">No clients match.</p>
      ) : (
        <ClientTable rows={rows} showPayment limited={secretarial} />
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
