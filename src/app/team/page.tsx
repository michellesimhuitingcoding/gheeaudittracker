import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActivityBadge } from "@/components/activity-badge";
import { AvailabilityBadge } from "@/components/availability-badge";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { DataTable } from "@/components/ui";
import { UtilisationCell } from "@/components/utilisation";
import { availability } from "@/lib/away/status";
import { requireStaff } from "@/lib/current-staff";
import { isLeadershipRole } from "@/lib/roles";
import { formatDateTime } from "@/lib/format";
import { ROLE_LABELS } from "@/lib/roles";
import { teamOverview } from "@/lib/team/service";

export const metadata: Metadata = { title: "Team Overview" };

async function Team() {
  const viewer = await requireStaff();
  if (!isLeadershipRole(viewer.role)) return <NoPermission />;
  const firm = viewer.role === "PARTNER";

  const now = new Date();
  const team = await teamOverview(viewer, now);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-navy/70">
        Juniors, Seniors and Audit Administrative staff currently assigned to {firm ? "any of the firm’s clients" : "your clients"}. Utilisation is billable hours (Work and Overtime on
        any job) ÷ available hours (8 per weekday, less public holidays).
      </p>
      <DataTable>
        <thead>
          <tr>
            <th>Name</th>
            <th>Role</th>
            <th>{firm ? "Clients" : "Your clients"}</th>
            <th>Audit jobs</th>
            <th>Hours this week</th>
            <th>Utilisation (month to date)</th>
            <th>Last check-in (MYT)</th>
          </tr>
        </thead>
        <tbody>
          {team.map((member) => (
            <tr key={member.id}>
              <td>
                <div className="flex flex-col items-start gap-1">
                  {member.name}
                  <AvailabilityBadge {...availability(member, now)} />
                </div>
              </td>
              <td>{ROLE_LABELS[member.role]}</td>
              <td>
                <ul className="flex flex-col gap-1">
                  {member.clients.map((client) => (
                    <li key={client.id}>
                      <Link href={`/clients/${client.id}`} className="underline">
                        {client.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </td>
              <td>{member.jobs}</td>
              <td>{member.hoursThisWeek}</td>
              <td>
                <UtilisationCell utilisation={member.utilisation} />
              </td>
              <td>
                {member.lastCheckIn ? (
                  <div className="flex flex-col gap-1">
                    {formatDateTime(member.lastCheckIn)}
                    <ActivityBadge lastActivity={member.lastCheckIn} now={now} />
                  </div>
                ) : (
                  <span className="text-navy/70">No check-ins</span>
                )}
              </td>
            </tr>
          ))}
          {team.length === 0 && (
            <tr>
              <td colSpan={7} className="text-navy/70">
                {firm ? "No Juniors, Seniors or Audit Administrative staff are assigned to any client." : "No Juniors, Seniors or Audit Administrative staff are assigned to your clients."}
              </td>
            </tr>
          )}
        </tbody>
      </DataTable>
    </div>
  );
}

export default function TeamPage() {
  return (
    <PageShell title="Team Overview">
      <Suspense fallback={null}>
        <Team />
      </Suspense>
    </PageShell>
  );
}
