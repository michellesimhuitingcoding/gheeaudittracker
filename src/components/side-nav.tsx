"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import { Fragment, useEffect, useState } from "react";
import { BrandLogo, LogoImage } from "@/components/brand-logo";
import { NavIcon } from "@/components/nav-icon";
import { useShell } from "@/components/shell-state";
import { NAV_GROUP_LABELS } from "@/lib/nav-groups";
import type { NavItem } from "@/lib/navigation";

type User = { name: string; roleLabel: string };

function isActive(pathname: string, href: string) {
  // Tax jobs live under the Jobs menu item.
  if (href === "/jobs" && (pathname === "/tax-jobs" || pathname.startsWith("/tax-jobs/"))) return true;
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");

// Minimised rail: the logo once uploaded, otherwise the GS initials.
function RailMark() {
  const [hasLogo, setHasLogo] = useState(true);
  return (
    <div className="flex h-10 w-10 items-center justify-center rounded-md bg-white text-navy">
      {hasLogo && <LogoImage className="h-auto w-9 object-contain" onStatus={(status) => setHasLogo(status !== "missing")} />}
      {!hasLogo && <span className="text-sm font-bold tracking-wider">GS</span>}
    </div>
  );
}

function NavLinks({ items, collapsed, onNavigate }: { items: NavItem[]; collapsed: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-2 py-3">
      {items.map((item, index) => {
        const active = isActive(pathname, item.href);
        const startsGroup = item.group !== undefined && item.group !== items[index - 1]?.group;
        return (
          <Fragment key={item.key}>
            {startsGroup &&
              (collapsed ? (
                <span className="mx-3 my-2 border-t border-white/20" aria-hidden />
              ) : (
                <span className="px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wider text-white/50">
                  {NAV_GROUP_LABELS[item.group!]}
                </span>
              ))}
          <Link
            href={item.href}
            title={collapsed ? item.label : undefined}
            aria-current={active ? "page" : undefined}
            onClick={onNavigate}
            className={`relative flex items-center gap-3 rounded-md py-2 text-sm transition-colors ${
              collapsed ? "justify-center px-0" : "px-3"
            } ${active ? "bg-cobalt font-medium text-white" : "text-white/80 hover:bg-cobalt/60 hover:text-white"}`}
          >
            {active && <span className="absolute inset-y-1.5 left-0 w-1 rounded-r bg-gold" aria-hidden />}
            <NavIcon name={item.key} className="h-5 w-5 shrink-0" />
            {!collapsed && <span className="truncate">{item.label}</span>}
            {item.count !== undefined && (
              <span className={`rounded-full bg-red-700 px-1.5 text-xs font-bold text-white ${collapsed ? "absolute right-1 top-0" : "ml-auto"}`}>{item.count}</span>
            )}
          </Link>
          </Fragment>
        );
      })}
    </nav>
  );
}

function UserFooter({ user, collapsed }: { user: User; collapsed: boolean }) {
  return (
    <div className={`flex flex-col gap-2 border-t border-white/15 p-3 ${collapsed ? "items-center" : ""}`}>
      {collapsed ? (
        <span
          title={`${user.name} · ${user.roleLabel}`}
          className="flex h-8 w-8 items-center justify-center rounded-full bg-gold text-xs font-semibold text-navy"
        >
          {initials(user.name)}
        </span>
      ) : (
        <div className="flex min-w-0 flex-col text-sm">
          <span className="truncate font-medium text-white">{user.name}</span>
          <span className="truncate text-xs text-white/70">{user.roleLabel}</span>
        </div>
      )}
      <button
        type="button"
        onClick={() => signOut({ callbackUrl: "/login" })}
        title={collapsed ? "Log out" : undefined}
        className={`flex items-center gap-3 rounded-md py-2 text-sm text-white/80 hover:bg-cobalt/60 hover:text-white ${
          collapsed ? "justify-center px-2" : "px-3"
        }`}
      >
        <NavIcon name="logout" className="h-5 w-5 shrink-0" />
        {!collapsed && <span>Log out</span>}
      </button>
    </div>
  );
}

export function SideNav({ items, user }: { items: NavItem[]; user: User }) {
  const { isSidebarCollapsed: collapsed, toggleSidebar, isDrawerOpen, setDrawerOpen } = useShell();

  useEffect(() => {
    if (!isDrawerOpen) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setDrawerOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isDrawerOpen, setDrawerOpen]);

  return (
    <>
      <aside
        className={`sticky top-0 z-40 hidden h-screen shrink-0 flex-col bg-navy transition-[width] duration-200 md:flex ${
          collapsed ? "w-16" : "w-60"
        }`}
      >
        <div className={`flex items-center border-b border-white/15 ${collapsed ? "justify-center p-3" : "p-3"}`}>
          {collapsed ? <RailMark /> : <div className="w-full"><BrandLogo variant="sidebar" /></div>}
        </div>
        <NavLinks items={items} collapsed={collapsed} />
        <UserFooter user={user} collapsed={collapsed} />
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label={collapsed ? "Extend sidebar" : "Minimise sidebar"}
          title={collapsed ? "Extend" : "Minimise"}
          className="absolute -right-3 top-16 flex h-6 w-6 items-center justify-center rounded-full border border-line bg-white text-sm font-bold leading-none text-navy shadow hover:bg-cobalt hover:text-white"
        >
          {collapsed ? "›" : "‹"}
        </button>
      </aside>

      {isDrawerOpen && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 bg-navy/50"
          />
          <aside className="relative flex h-full w-72 max-w-[85vw] flex-col bg-navy shadow-xl">
            <div className="flex items-center gap-2 border-b border-white/15 p-3">
              <div className="min-w-0 flex-1">
                <BrandLogo variant="sidebar" />
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close menu"
                className="rounded p-1.5 text-white/80 hover:bg-cobalt/60 hover:text-white"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-5 w-5" aria-hidden>
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
            <NavLinks items={items} collapsed={false} onNavigate={() => setDrawerOpen(false)} />
            <UserFooter user={user} collapsed={false} />
          </aside>
        </div>
      )}
    </>
  );
}
