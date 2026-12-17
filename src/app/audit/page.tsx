import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageShell } from "@/components/page-shell";
import { DataTable } from "@/components/ui";
import { AUDIT_ACTIONS, isAuditAction } from "@/lib/audit";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { describeChanges, formatDateTime } from "@/lib/format";
import { auditScope, visibleChanges } from "@/lib/audit-visibility";

export const metadata: Metadata = { title: "Audit log" };

const PAGE_SIZE = 50;

type Search = { actor?: string | string[]; action?: string | string[]; page?: string | string[] };

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function pageHref(search: { actor?: string; action?: string }, page: number) {
  const params = new URLSearchParams();
  if (search.actor) params.set("actor", search.actor);
  if (search.action) params.set("action", search.action);
  params.set("page", String(page));
  return `/audit?${params}`;
}

async function AuditLog({ searchParams }: { searchParams: Promise<Search> }) {
  const viewer = await requireStaff();
  const raw = await searchParams;
  const actor = first(raw.actor) || undefined;
  const actionParam = first(raw.action);
  const action = isAuditAction(actionParam) ? actionParam : undefined;
  const page = Math.max(1, Number.parseInt(first(raw.page) ?? "1", 10) || 1);

  const [staff, entries] = await Promise.all([
    db.staff.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, role: true } }),
    db.auditLog.findMany({
      where: { AND: [{ actorId: actor, action }, auditScope(viewer)] },
      orderBy: [{ at: "desc" }, { id: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE + 1,
      include: { actor: { select: { name: true } } },
    }),
  ]);
  const hasOlder = entries.length > PAGE_SIZE;
  const names = new Map(staff.map((member) => [member.id, member.name]));
  const people = new Map(staff.map((member) => [member.id, member]));
  const clientIds = [...new Set(entries.filter((entry) => entry.entityType === "Client").map((entry) => entry.entityId))];
  const clients = await db.client.findMany({
    where: { id: { in: clientIds.filter((id): id is string => Boolean(id)) } },
    select: { id: true, name: true },
  });
  const clientNames = new Map(clients.map((client) => [client.id, client.name]));
  const jobIds = [...new Set(entries.filter((entry) => entry.entityType === "AuditJob").map((entry) => entry.entityId))];
  const jobs = await db.auditJob.findMany({
    where: { id: { in: jobIds.filter((id): id is string => Boolean(id)) } },
    select: { id: true, year: true, client: { select: { name: true } } },
  });
  const jobNames = new Map(jobs.map((job) => [job.id, `${job.client.name} · FY ${job.year}`]));
  const recordName = (entityType: string | null, entityId: string | null) => {
    if (!entityId) return "—";
    if (entityType === "Staff") return names.get(entityId) ?? "—";
    if (entityType === "Client") return clientNames.get(entityId) ?? "—";
    if (entityType === "AuditJob") return jobNames.get(entityId) ?? "—";
    return "—";
  };

  return (
    <div className="flex flex-col gap-4">
      <form className="flex flex-wrap items-end gap-3 text-sm">
        <label className="flex flex-col gap-1 text-navy">
          Person
          <select name="actor" defaultValue={actor ?? ""} className="rounded-md border border-line bg-white px-3 py-2 text-sm text-navy">
            <option value="">Everyone</option>
            {staff.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-navy">
          Action
          <select name="action" defaultValue={action ?? ""} className="rounded-md border border-line bg-white px-3 py-2 text-sm text-navy">
            <option value="">All actions</option>
            {Object.entries(AUDIT_ACTIONS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="rounded-md bg-cobalt px-5 py-2 font-semibold text-white hover:bg-navy">
          Filter
        </button>
      </form>

      <DataTable>
        <thead>
          <tr>
            <th>When (MYT)</th>
            <th>Who</th>
            <th>Action</th>
            <th>Record</th>
            <th>Details</th>
          </tr>
        </thead>
        <tbody>
          {entries.slice(0, PAGE_SIZE).map((entry) => (
            <tr key={entry.id}>
              <td className="whitespace-nowrap">{formatDateTime(entry.at)}</td>
              <td>{entry.actor?.name ?? "—"}</td>
              <td>{isAuditAction(entry.action) ? AUDIT_ACTIONS[entry.action] : entry.action}</td>
              <td>
                {recordName(entry.entityType, entry.entityId)}
              </td>
              <td>
                {describeChanges(visibleChanges(viewer, entry.changes, entry.entityType === "Staff" ? people.get(entry.entityId ?? "") : undefined)).map((line) => (
                  <div key={line}>{line}</div>
                ))}
                {entry.detail && <div>{entry.detail}</div>}
              </td>
            </tr>
          ))}
          {entries.length === 0 && (
            <tr>
              <td colSpan={5} className="text-navy/70">
                No entries.
              </td>
            </tr>
          )}
        </tbody>
      </DataTable>

      <nav className="flex gap-4 text-sm">
        {page > 1 && (
          <Link href={pageHref({ actor, action }, page - 1)} className="underline">
            Newer
          </Link>
        )}
        {hasOlder && (
          <Link href={pageHref({ actor, action }, page + 1)} className="underline">
            Older
          </Link>
        )}
      </nav>
    </div>
  );
}

export default function AuditPage({ searchParams }: PageProps<"/audit">) {
  return (
    <PageShell title="Audit log">
      <Suspense fallback={null}>
        <AuditLog searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}
