import type { Metadata } from "next";
import { Suspense } from "react";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { DataTable, ViewOnly } from "@/components/ui";
import type { Role } from "@/generated/prisma/enums";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/deadlines";
import { hasRole } from "@/lib/permissions";
import { ROLE_LABELS, MANAGER_ROLES, OPERATIONAL_ROLES } from "@/lib/roles";
import { EDIT_HOURLY_RATES, MANAGE_PUBLIC_HOLIDAYS, VIEW_HOURLY_RATES, canSeeRate } from "@/lib/timecost/permissions";
import { formatRinggit } from "@/lib/timecost/timecost";
import { STANDARD_HOURS_PER_DAY } from "@/lib/timecost/utilisation";
import { addPublicHolidayAction, removePublicHolidayAction, setHourlyRateAction } from "./actions";
import { HourlyRateForm, PublicHolidayForm, RemoveHolidayButton } from "./rate-forms";

export const metadata: Metadata = { title: "Rates & holidays" };

// Roles that log time, so their hours carry a timecost.
const RATED_ROLES: readonly Role[] = [...OPERATIONAL_ROLES, ...MANAGER_ROLES, "PARTNER"];

async function Rates() {
  const viewer = await requireStaff();
  if (!hasRole(viewer.role, VIEW_HOURLY_RATES)) return <NoPermission />;
  const canEditRates = hasRole(viewer.role, EDIT_HOURLY_RATES);
  const canEditHolidays = hasRole(viewer.role, MANAGE_PUBLIC_HOLIDAYS);

  const [staff, holidays] = await Promise.all([
    db.staff.findMany({
      where: { active: true, role: { in: [...RATED_ROLES] } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, role: true, hourlyRate: true },
    }),
    db.publicHoliday.findMany({ orderBy: { date: "desc" } }),
  ]);

  return (
    <div className="flex flex-col gap-10">
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-navy/80">Hourly rates</h2>
        <p className="text-sm text-navy/80">
          Manual estimates used for timecost (hours × hourly rate).
        </p>
        {!canEditRates && <ViewOnly>View only. Only Audit Administrative and Master Admin change the rates.</ViewOnly>}
        <DataTable className="max-w-3xl">
          <thead>
            <tr>
              <th>Name</th>
              <th>Role</th>
              <th>Hourly rate</th>
            </tr>
          </thead>
          <tbody>
            {staff.map((member) => (
              <tr key={member.id}>
                <td>{member.name}</td>
                <td>{ROLE_LABELS[member.role]}</td>
                <td>
                  {canEditRates ? (
                    <HourlyRateForm
                      action={setHourlyRateAction.bind(null, member.id)}
                      current={member.hourlyRate?.toFixed(2) ?? ""}
                    />
                  ) : !canSeeRate(viewer, member) ? (
                    <span className="text-navy/80">Private</span>
                  ) : member.hourlyRate ? (
                    formatRinggit(Number(member.hourlyRate))
                  ) : (
                    <span className="text-navy/80">Not set</span>
                  )}
                </td>
              </tr>
            ))}
            {staff.length === 0 && (
              <tr>
                <td colSpan={3} className="text-navy/80">
                  No active staff log time.
                </td>
              </tr>
            )}
          </tbody>
        </DataTable>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-navy/80">Public holidays</h2>
        <p className="text-sm text-navy/80">
          Available hours for utilisation are {STANDARD_HOURS_PER_DAY} per weekday, less these holidays.
        </p>
        {canEditHolidays && <PublicHolidayForm action={addPublicHolidayAction} />}
        <DataTable className="max-w-3xl">
          <thead>
            <tr>
              <th>Date</th>
              <th>Name</th>
              {canEditHolidays && <th />}
            </tr>
          </thead>
          <tbody>
            {holidays.map((holiday) => (
              <tr key={holiday.id}>
                <td>{formatDate(holiday.date)}</td>
                <td>{holiday.name}</td>
                {canEditHolidays && (
                  <td>
                    <RemoveHolidayButton action={removePublicHolidayAction.bind(null, holiday.id)} />
                  </td>
                )}
              </tr>
            ))}
            {holidays.length === 0 && (
              <tr>
                <td colSpan={canEditHolidays ? 3 : 2} className="text-navy/80">
                  No public holidays set.
                </td>
              </tr>
            )}
          </tbody>
        </DataTable>
      </section>
    </div>
  );
}

export default function RatesPage() {
  return (
    <PageShell title="Rates & holidays">
      <Suspense fallback={null}>
        <Rates />
      </Suspense>
    </PageShell>
  );
}
