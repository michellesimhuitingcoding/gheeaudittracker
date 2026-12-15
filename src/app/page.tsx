import { Suspense } from "react";
import { MorningBriefing } from "@/app/morning-briefing";
import { PageShell } from "@/components/page-shell";
import { requireStaff } from "@/lib/current-staff";
import { ROLE_LABELS } from "@/lib/roles";

async function Welcome() {
  const staff = await requireStaff();

  return (
    <div className="flex flex-col gap-6">
      <MorningBriefing viewer={staff} />
      <section className="rounded-lg border border-t-4 border-line border-t-gold bg-white p-5">
        <p className="text-lg font-semibold text-navy">Welcome, {staff.name}</p>
        <p className="text-sm text-navy/70">{ROLE_LABELS[staff.role]}</p>
      </section>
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
