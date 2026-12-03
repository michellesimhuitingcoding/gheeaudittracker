import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import { AppNav } from "@/components/app-nav";
import { NotificationBell } from "@/components/notification-bell";
import { DrawerButton, ShellProvider, SidebarPlaceholder } from "@/components/shell-state";

// The signed-in workspace: navy sidebar (minimisable; a drawer below 768px),
// a sticky white header and a wide content area that never overflows.
export function PageShell({ title, back, children }: { title: string; back?: string; children: ReactNode }) {
  return (
    <ShellProvider>
      <div className="flex min-h-screen flex-1">
        <Suspense fallback={<SidebarPlaceholder />}>
          <AppNav />
        </Suspense>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b border-line bg-white px-4 md:px-6">
            <DrawerButton />
            <span className="h-6 w-1 shrink-0 rounded bg-gold" aria-hidden />
            <h1 className="min-w-0 flex-1 truncate text-lg font-semibold text-navy">{title}</h1>
            <span className="hidden rounded-full border border-gold px-2.5 py-0.5 text-xs font-semibold tracking-[0.15em] text-navy sm:inline">
              GHEE SPACE
            </span>
            <Suspense fallback={null}>
              <NotificationBell />
            </Suspense>
          </header>
          <main className="mx-auto flex w-full min-w-0 max-w-[1680px] flex-1 flex-col gap-6 px-6 py-5">
            {back && (
              <Link href={back} className="self-start text-sm text-cobalt underline">
                ← Back
              </Link>
            )}
            {children}
          </main>
        </div>
      </div>
    </ShellProvider>
  );
}
