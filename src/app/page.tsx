import { Suspense } from "react";
import { MorningBriefing } from "@/app/morning-briefing";
import { WaitingList } from "@/app/waiting-list";
import { PageShell } from "@/components/page-shell";
import { requireStaff } from "@/lib/current-staff";

async function Welcome() {
  const staff = await requireStaff();

  return (
    <div className="flex flex-col gap-6">
      <MorningBriefing viewer={staff} />
      <WaitingList viewer={staff} />
    </div>
  );
}

export default function Home() {
  return (
    <PageShell title="Home">
      <Suspense fallback={null}>
        <Welcome />
      </Suspense>
    </PageShell>
  );
}
