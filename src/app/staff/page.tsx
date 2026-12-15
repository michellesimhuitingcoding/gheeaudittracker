import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { DataTable, StatusPill } from "@/components/ui";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/deadlines";
import { hasRole } from "@/lib/permissions";
import { RECORD_LAST_DAY } from "@/lib/resignation/schema";
import { ROLE_LABELS } from "@/lib/roles";

export const metadata: Metadata = { title: "Staff" };

async function StaffList() {
  const actor = await requireStaff();
  if (!hasRole(actor.role, RECORD_LAST_DAY)) return <NoPermission />;

  const staff = await db.staff.findMany({
    orderBy: { name: "asc" },
    select: { id: true, staffId: true, name: true, email: true, role: true, active: true, lastDay: true },
  });

  return (
    <div className="flex flex-col gap-4">
      {actor.role === "MASTER_ADMIN" && (
        <Link
          href="/staff/new"
          className="self-start rounded-md bg-cobalt px-5 py-2 text-sm font-semibold text-white hover:bg-navy"
        >
          Add staff
        </Link>
      )}
      <DataTable>
        <thead>
          <tr>
            <th>Staff ID</th>
            <th>Name</th>
            <th>Email</th>
            <th>Role</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {staff.map((member) => (
            <tr key={member.id}>
              <td>{member.staffId}</td>
              <td>
                <Link href={`/staff/${member.id}`} className="underline">
                  {member.name}
                </Link>
              </td>
              <td>{member.email}</td>
              <td>{ROLE_LABELS[member.role]}</td>
              <td>
                <span className="flex flex-wrap gap-2">
                  <StatusPill tone={member.active ? "cobalt" : "muted"}>{member.active ? "Active" : "Inactive"}</StatusPill>
                  {member.active && member.lastDay && (
                    <StatusPill tone="gold">Leaving {formatDate(member.lastDay)}</StatusPill>
                  )}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </DataTable>
    </div>
  );
}

export default function StaffPage() {
  return (
    <PageShell title="Staff">
      <Suspense fallback={null}>
        <StaffList />
      </Suspense>
    </PageShell>
  );
}
