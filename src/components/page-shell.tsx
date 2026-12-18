import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import { AppNav } from "@/components/app-nav";
import { BackButton } from "@/components/back-button";
import { HeaderAvailability } from "@/components/header-availability";
import { NotificationBell } from "@/components/notification-bell";
import { DrawerButton, ShellProvider, SidebarPlaceholder } from "@/components/shell-state";

// The signed-in workspace: navy sidebar (minimisable; a drawer below 768px),
// a sticky white header and a wide content area that never overflows.
// `parent` adds a breadcrumb (e.g. Clients / Client) to the header on detail
// and sub-pages; the sidebar handles the rest of the navigation.
export function PageShell({
  title,
  parent,
  children,
}: {
  title: string;
  parent?: { label: string; href: string };
  children: ReactNode;
}) {
  return (
    <ShellProvider>
      <div className="flex min-h-screen flex-1">
        <Suspense fallback={<SidebarPlaceholder />}>
          <AppNav />
        </Suspense>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b border-line bg-white px-4 md:px-6">
            <DrawerButton />
            {title !== "Home" && <BackButton fallback={parent?.href ?? "/"} />}
            <span className="h-6 w-1 shrink-0 rounded bg-gold" aria-hidden />
            <div className="flex min-w-0 flex-1 items-baseline gap-2">
              {parent && (
                <nav aria-label="Breadcrumb" className="flex shrink-0 items-baseline gap-2 text-sm text-navy/70">
                  <Link href={parent.href} className="hover:text-cobalt hover:underline">
                    {parent.label}
                  </Link>
                  <span aria-hidden>/</span>
                </nav>
              )}
              <h1 className="min-w-0 truncate text-lg font-semibold text-navy">{title}</h1>
            </div>
            <span aria-label="GHEE SPACE" className="hidden items-baseline gap-1 rounded-full border border-gold px-2.5 py-0.5 font-semibold tracking-[0.15em] text-navy sm:inline-flex">
              <span className="text-sm">GHEE</span>
              <span className="text-[10px]">SPACE</span>
            </span>
            <Suspense fallback={null}>
              <HeaderAvailability />
            </Suspense>
            <Suspense fallback={null}>
              <NotificationBell />
            </Suspense>
          </header>
          <main className="mx-auto flex w-full min-w-0 max-w-[1680px] flex-1 flex-col gap-6 px-6 py-5">
            {children}
          </main>
        </div>
      </div>
    </ShellProvider>
  );
}
