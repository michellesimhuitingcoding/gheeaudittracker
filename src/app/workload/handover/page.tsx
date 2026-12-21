import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card } from "@/components/ui";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { PlanningTabsBar } from "@/components/planning-tabs";
import { clientPeopleOptions } from "@/lib/clients/queries";
import { requireStaff } from "@/lib/current-staff";
import { leaverWork, leaversOverview } from "@/lib/staff/handover";
import { isManagerRole } from "@/lib/roles";
import { canViewWorkload } from "@/lib/workload/workload";
import { reassignLeaverAction } from "./actions";
import { HandoverForm } from "./handover-form";

export const metadata: Metadata = { title: "Resignation handover" };
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

async function Handover({ searchParams }: { searchParams: Promise<{ staff?: string | string[] }> }) {
  const viewer = await requireStaff();
  // Who is on notice is HR information: only the people who may act on it (Managers) or review it (Partners, Master Admin) see this page.
  if (!canViewWorkload(viewer.role) || !(isManagerRole(viewer.role) || viewer.role === "PARTNER" || viewer.role === "MASTER_ADMIN")) return <NoPermission />;
  const raw = (await searchParams).staff;
  const staffId = (Array.isArray(raw) ? raw[0] : raw)?.slice(0, 40);
  const leavers = await leaversOverview(viewer);
  const work = staffId ? await leaverWork(viewer, staffId) : null;
  const people = work ? await clientPeopleOptions() : null;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-navy/80">
        Staff on notice work until their last day. Nothing moves by itself. The company&rsquo;s Manager chooses a replacement and the companies to move. Partners and the Master Admin can look but not move.
      </p>
      <Card title={`Staff on notice (${leavers.length})`}>
        <ul className="flex flex-col gap-1 text-sm">
          {leavers.map((l) => (
            <li key={l.id}>
              <Link href={`/workload/handover?staff=${l.id}`} className="font-medium text-cobalt hover:underline">{l.name}</Link> · last day {dmy(l.lastDay)} · {l.companies} {l.companies === 1 ? "company" : "companies"}
            </li>
          ))}
          {leavers.length === 0 && <li className="text-navy/80">Nobody is on notice.</li>}
        </ul>
      </Card>
      {work && people && (
        <Card title={`${work.person.name}${work.person.lastDay ? `, last day ${dmy(work.person.lastDay)}` : ""}`}>
          {!work.person.lastDay && <p className="mb-2 text-sm text-gold-ink">No last day is recorded for this person. You can still move companies.</p>}
          <HandoverForm action={reassignLeaverAction.bind(null, work.person.id)} rows={work.companies} people={people.seniors.filter((p) => p.id !== work.person.id)} leaverName={work.person.name} />
        </Card>
      )}
    </div>
  );
}

export default function HandoverPage({ searchParams }: { searchParams: Promise<{ staff?: string | string[] }> }) {
  return (
    <PageShell title="Job Planning & Allocation">
      <Suspense fallback={null}>
        <PlanningTabsBar active="allocation" />
      </Suspense>
      <Suspense fallback={null}>
        <Handover searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}
