import { Suspense } from "react";
import { ClientDrawer } from "@/app/drawer/client-drawer";
import { HomeAlerts } from "@/app/home-alerts";
import { HomeDashboard } from "@/app/home-dashboard";
import { MorningBriefing } from "@/app/morning-briefing";
import { TimesheetReminder } from "@/app/timesheet-reminder";
import { WaitingList } from "@/app/waiting-list";
import { PageShell } from "@/components/page-shell";
import { requireStaff } from "@/lib/current-staff";

type RawSearch = Record<string, string | string[] | undefined>;

// One place for the day: the briefing, the alerts, what is waiting on you and, for Managers and
// Partners, the deadlines and over-budget jobs.
async function Home({ searchParams }: { searchParams: Promise<RawSearch> }) {
  const staff = await requireStaff();
  const raw = await searchParams;

  return (
    <div className="flex flex-col gap-6">
      <MorningBriefing viewer={staff} />
      <TimesheetReminder viewer={staff} />
      <HomeAlerts viewer={staff} />
      <WaitingList viewer={staff} />
      <HomeDashboard raw={raw} />
    </div>
  );
}

export default function HomePage({ searchParams }: PageProps<"/">) {
  return (
    <PageShell title="Home">
      <Suspense fallback={null}>
        <Home searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={null}>
        <ClientDrawer basePath="/" searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}
