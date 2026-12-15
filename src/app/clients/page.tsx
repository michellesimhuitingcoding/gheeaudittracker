import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageShell } from "@/components/page-shell";
import { DataTable, StatusPill } from "@/components/ui";
import { clientListWhere, groupByManager, parseClientListSearch, type ClientListSearch, type Show } from "@/lib/clients/list";
import {
  CLIENT_STATUSES,
  CLIENT_STATUS_LABELS,
  ENTITY_TYPES,
  ENTITY_TYPE_LABELS,
  PAYMENT_STATUSES,
  PAYMENT_STATUS_LABELS,
  SERVICES,
  SERVICE_LABELS,
  formatFye,
} from "@/lib/clients/options";
import { canCreateClient, clientListFilter } from "@/lib/clients/permissions";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { isManagerRole, isOperationalRole } from "@/lib/roles";
import { clientStatusTone, paymentTone } from "@/lib/status-tones";
import { formCApplies, formatDate, nextFormCDue, todayDate } from "@/lib/deadlines";

export const metadata: Metadata = { title: "Clients" };

type RawSearch = Record<string, string | string[] | undefined>;

const selectClass = "rounded-md border border-line bg-white px-3 py-2 text-sm text-navy";

function showHref(search: ClientListSearch, show: Show) {
  const params = new URLSearchParams();
  if (search.q) params.set("q", search.q);
  if (search.entityType) params.set("entityType", search.entityType);
  if (search.service) params.set("service", search.service);
  if (search.status) params.set("status", search.status);
  if (search.payment) params.set("payment", search.payment);
  params.set("show", show);
  const query = params.toString();
  return query ? `/clients?${query}` : "/clients";
}

function Filter<T extends string>({
  name,
  label,
  value,
  options,
  labels,
}: {
  name: string;
  label: string;
  value: T | undefined;
  options: T[];
  labels: Record<T, string>;
}) {
  return (
    <label className="flex flex-col gap-1 text-navy">
      {label}
      <select name={name} defaultValue={value ?? ""} className={selectClass}>
        <option value="">All</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {labels[option]}
          </option>
        ))}
      </select>
    </label>
  );
}

async function ClientList({ searchParams }: { searchParams: Promise<RawSearch> }) {
  const viewer = await requireStaff();
  const search = parseClientListSearch(await searchParams);
  // Everyone sees every client. Staff and Managers start on their own.
  const hasOwnList = viewer.role === "PARTNER" || isManagerRole(viewer.role) || isOperationalRole(viewer.role);
  const requested = search.show ?? (isManagerRole(viewer.role) || isOperationalRole(viewer.role) ? "mine" : "all");
  const show: Show = requested === "mine" && !hasOwnList ? "all" : requested;
  const visible = (show === "mine" && clientListFilter(viewer, { mine: true })) || {};
  const seesPrivate = !isOperationalRole(viewer.role);

  const clients = await db.client.findMany({
    where: clientListWhere(visible, { ...search, show }, { includeTin: seesPrivate }),
    orderBy: { name: "asc" },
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
      manager: { select: { name: true } },
      partner: { select: { name: true } },
    },
  });
  const unassignedCount = await db.client.count({ where: { managerId: null } });
  const groups = groupByManager(clients);
  const today = todayDate();
  const shows: { show: Show; label: string }[] = [
    { show: "all", label: "All Clients" },
    ...(hasOwnList ? [{ show: "mine" as const, label: "My Clients" }] : []),
    { show: "unassigned", label: `No Manager yet (${unassignedCount})` },
  ];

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
            <Link
              key={option.show}
              href={showHref(search, option.show)}
              aria-current={show === option.show ? "page" : undefined}
              className={
                show === option.show
                  ? "rounded-md bg-cobalt px-3 py-1.5 text-white"
                  : "rounded-md border border-line bg-white px-3 py-1.5 text-navy"
              }
            >
              {option.label}
            </Link>
          ))}
        </nav>
      </div>

      <form className="flex flex-wrap items-end gap-3 text-sm">
        <input type="hidden" name="show" value={show} />
        <label className="flex flex-col gap-1 text-navy">
          Search
          <input
            name="q"
            defaultValue={search.q ?? ""}
            placeholder={seesPrivate ? "Name, reg. no. or TIN" : "Name or reg. no."}
            className={selectClass}
          />
        </label>
        <Filter name="entityType" label="Entity" value={search.entityType} options={ENTITY_TYPES} labels={ENTITY_TYPE_LABELS} />
        <Filter name="service" label="Service" value={search.service} options={SERVICES} labels={SERVICE_LABELS} />
        <Filter name="status" label="Status" value={search.status} options={CLIENT_STATUSES} labels={CLIENT_STATUS_LABELS} />
        {seesPrivate && (
          <Filter name="payment" label="Payment" value={search.payment} options={PAYMENT_STATUSES} labels={PAYMENT_STATUS_LABELS} />
        )}
        <button type="submit" className="rounded-md bg-cobalt px-5 py-2 font-semibold text-white hover:bg-navy">
          Apply
        </button>
        <Link href={showHref({}, show)} className="py-2 text-navy/70 underline">
          Clear
        </Link>
      </form>

      <p className="text-sm text-navy/70">
        {clients.length} {clients.length === 1 ? "client" : "clients"}
      </p>

      {groups.length === 0 && <p className="text-sm text-navy/70">No clients match.</p>}
      {groups.map((group) => (
        <section key={group.manager} className="flex flex-col gap-2">
          <h2 className="font-medium text-navy">
            {group.manager} <span className="font-normal text-navy/60">({group.clients.length})</span>
          </h2>
          <DataTable>
            <thead>
              <tr>
                <th>Client</th>
                <th>Entity</th>
                <th>Reg. no.</th>
                <th>FYE</th>
                <th>Form C due</th>
                <th>Partner</th>
                <th>Services</th>
                {seesPrivate && <th>Payment</th>}
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {group.clients.map((client) => (
                <tr key={client.id}>
                  <td>
                    <Link href={`/clients/${client.id}`} className="underline">
                      {client.name}
                    </Link>
                  </td>
                  <td>{ENTITY_TYPE_LABELS[client.entityType]}</td>
                  <td>{client.regNo ?? "—"}</td>
                  <td>{formatFye(client.fyeDay, client.fyeMonth)}</td>
                  <td>
                    {formCApplies(client.entityType)
                      ? formatDate(nextFormCDue(client.fyeDay, client.fyeMonth, today))
                      : "—"}
                  </td>
                  <td>{client.partner?.name ?? "—"}</td>
                  <td>{client.services.map((service) => SERVICE_LABELS[service]).join(", ")}</td>
                  {seesPrivate && (
                    <td>
                      <StatusPill tone={paymentTone(client.paymentStatus)}>
                        {PAYMENT_STATUS_LABELS[client.paymentStatus]}
                      </StatusPill>
                    </td>
                  )}
                  <td>
                    <StatusPill tone={clientStatusTone(client.status)}>{CLIENT_STATUS_LABELS[client.status]}</StatusPill>
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </section>
      ))}
    </div>
  );
}

export default function ClientsPage({ searchParams }: PageProps<"/clients">) {
  return (
    <PageShell title="Clients">
      <Suspense fallback={null}>
        <ClientList searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}
