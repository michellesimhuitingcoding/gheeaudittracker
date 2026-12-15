import Link from "next/link";
import { Suspense } from "react";
import { NavIcon } from "@/components/nav-icon";
import { MorningBriefing } from "@/app/morning-briefing";
import { PageShell } from "@/components/page-shell";
import { requireStaff } from "@/lib/current-staff";
import { navItemsFor } from "@/lib/navigation";
import { ROLE_LABELS } from "@/lib/roles";

async function Welcome() {
  const staff = await requireStaff();
  const shortcuts = navItemsFor(staff).filter((item) => item.key !== "home");

  return (
    <div className="flex flex-col gap-6">
      <MorningBriefing viewer={staff} />
      <section className="rounded-lg border border-t-4 border-line border-t-gold bg-white p-5">
        <p className="text-lg font-semibold text-navy">Welcome, {staff.name}</p>
        <p className="text-sm text-navy/70">{ROLE_LABELS[staff.role]}</p>
      </section>
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {shortcuts.map((item) => (
          <Link
            key={item.key}
            href={item.href}
            className="flex items-center gap-3 rounded-lg border border-t-4 border-line border-t-cobalt bg-white px-4 py-3 text-sm font-medium text-navy hover:border-cobalt"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-alabaster text-cobalt">
              <NavIcon name={item.key} />
            </span>
            {item.label}
          </Link>
        ))}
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
