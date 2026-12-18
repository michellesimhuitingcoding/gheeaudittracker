import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { Card } from "@/components/ui";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { isoDate } from "@/lib/deadlines";
import { formatDateTime } from "@/lib/format";
import { hasRole } from "@/lib/permissions";
import { RECORD_LAST_DAY } from "@/lib/resignation/schema";
import { resetPasswordAction, setLastDayAction, setStaffActiveAction, unlockStaffAction, updateStaffAction } from "../actions";
import { ActiveToggle, LastDayForm, ResetPasswordForm, UnlockForm } from "../staff-account";
import { StaffForm } from "../staff-form";

export const metadata: Metadata = { title: "Edit staff" };

async function EditStaff({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireStaff();
  if (!hasRole(actor.role, RECORD_LAST_DAY)) return <NoPermission />;
  const isMasterAdmin = actor.role === "MASTER_ADMIN";

  const { id } = await params;
  const staff = await db.staff.findUnique({
    where: { id },
    select: {
      id: true,
      staffId: true,
      name: true,
      email: true,
      role: true,
      active: true,
      lastDay: true,
      lockedAt: true,
      officeExtension: true,
      passwordResetRequests: { where: { resolvedAt: null }, take: 1, select: { createdAt: true } },
    },
  });
  if (!staff) notFound();

  const lastChange = await db.auditLog.findFirst({
    where: { entityType: "Staff", entityId: staff.id, action: { startsWith: "STAFF_" } },
    orderBy: [{ at: "desc" }, { id: "desc" }],
    select: { at: true, actor: { select: { name: true } } },
  });

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      {lastChange && (
        <p className="text-sm text-navy/80">
          Last updated by {lastChange.actor?.name ?? "—"} at {formatDateTime(lastChange.at)}
        </p>
      )}
      {isMasterAdmin ? (
        <StaffForm action={updateStaffAction.bind(null, staff.id)} values={staff} submitLabel="Save changes" />
      ) : (
        <p className="rounded-lg border border-line bg-white p-5 text-sm font-medium text-navy">
          {staff.name} ({staff.staffId})
        </p>
      )}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      {staff.active && (
        <Card title="Last day">
          <LastDayForm
            action={setLastDayAction.bind(null, staff.id)}
            lastDay={staff.lastDay ? isoDate(staff.lastDay) : ""}
          />
        </Card>
      )}
      {isMasterAdmin && (
        <>
          <Card title="Access">
            <ActiveToggle action={setStaffActiveAction.bind(null, staff.id)} active={staff.active} />
          </Card>
          <Card title="Password">
            {staff.lockedAt && <UnlockForm action={unlockStaffAction.bind(null, staff.id)} />}
            {staff.passwordResetRequests[0] && (
              <p role="status" className="self-start rounded-md border border-gold/40 bg-gold/15 px-3 py-2 text-sm font-medium text-gold-ink">
                Asked for a password reset at {formatDateTime(staff.passwordResetRequests[0].createdAt)}.
              </p>
            )}
            <p className="text-sm text-navy/80">
              Set a password and give it to the staff member. Only the Master Admin can set or change it.
            </p>
            <ResetPasswordForm action={resetPasswordAction.bind(null, staff.id)} />
          </Card>
        </>
      )}
      </div>
    </div>
  );
}

export default function EditStaffPage({ params }: PageProps<"/staff/[id]">) {
  return (
    <PageShell title="Edit staff" parent={{ label: "Staff", href: "/staff" }}>
      <Suspense fallback={null}>
        <EditStaff params={params} />
      </Suspense>
    </PageShell>
  );
}
