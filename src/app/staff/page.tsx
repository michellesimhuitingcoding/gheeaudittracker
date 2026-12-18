import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { SET_AWAY, VIEW_STAFF_DIRECTORY } from "@/lib/away/schema";
import { availability } from "@/lib/away/status";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { formatDate, isoDate } from "@/lib/deadlines";
import { hasRole } from "@/lib/permissions";
import { RECORD_LAST_DAY } from "@/lib/resignation/schema";
import { ROLE_LABELS } from "@/lib/roles";
import { StaffDirectory, type StaffRow, StaffTable } from "./directory";

export const metadata: Metadata = { title: "Staff" };

async function StaffList() {
  const actor = await requireStaff();
  if (!hasRole(actor.role, VIEW_STAFF_DIRECTORY)) return <NoPermission />;

  const staff = await db.staff.findMany({
    select: {
      id: true,
      staffId: true,
      name: true,
      email: true,
      role: true,
      officeExtension: true,
      active: true,
      lastDay: true,
      unavailableFrom: true,
      unavailableTo: true,
      unavailableReason: true,
    },
    orderBy: { name: "asc" },
  });
  const rows: StaffRow[] = staff.map((member) => ({
    id: member.id,
    staffId: member.staffId,
    name: member.name,
    email: member.email,
    extension: member.officeExtension,
    role: member.role,
    roleLabel: ROLE_LABELS[member.role],
    active: member.active,
    leaving: member.active && member.lastDay ? formatDate(member.lastDay) : null,
    availability: availability(member),
    away: {
      id: member.id,
      name: member.name,
      from: member.unavailableFrom ? isoDate(member.unavailableFrom) : "",
      to: member.unavailableTo ? isoDate(member.unavailableTo) : "",
      reason: member.unavailableReason ?? "",
    },
  }));
  const canOpen = hasRole(actor.role, RECORD_LAST_DAY);
  const masterAdmins = rows.filter((row) => row.role === "MASTER_ADMIN");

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
      <StaffDirectory rows={rows.filter((row) => row.role !== "MASTER_ADMIN")} canOpen={canOpen} canSetAway={hasRole(actor.role, SET_AWAY)} />
      {actor.role === "MASTER_ADMIN" && (
        <section className="flex flex-col gap-2 border-t border-line pt-4">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-navy/80">Master Admin accounts</h2>
          <StaffTable rows={masterAdmins} canOpen />
        </section>
      )}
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
