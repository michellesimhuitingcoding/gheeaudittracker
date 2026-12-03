"use client";

import { createContext, type ReactNode, useCallback, useContext, useMemo, useState, useSyncExternalStore } from "react";

const STORAGE_KEY = "ghee_sidebar_collapsed";
const listeners = new Set<() => void>();

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeCollapsed(collapsed: boolean) {
  try {
    window.localStorage.setItem(STORAGE_KEY, collapsed ? "1" : "0");
  } catch {
    // Storage blocked (private window): the choice lasts for this page only.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

type ShellState = {
  isSidebarCollapsed: boolean;
  toggleSidebar: () => void;
  isDrawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
};

const ShellContext = createContext<ShellState | null>(null);

// Sidebar minimised/extended (remembered in this browser) and the mobile drawer.
export function ShellProvider({ children }: { children: ReactNode }) {
  const isSidebarCollapsed = useSyncExternalStore(subscribe, readCollapsed, () => false);
  const [isDrawerOpen, setDrawerOpen] = useState(false);
  const toggleSidebar = useCallback(() => writeCollapsed(!readCollapsed()), []);
  const value = useMemo(
    () => ({ isSidebarCollapsed, toggleSidebar, isDrawerOpen, setDrawerOpen }),
    [isSidebarCollapsed, toggleSidebar, isDrawerOpen],
  );
  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>;
}

export function useShell(): ShellState {
  const state = useContext(ShellContext);
  if (!state) throw new Error("useShell must be used inside ShellProvider.");
  return state;
}

export function DrawerButton() {
  const { setDrawerOpen } = useShell();
  return (
    <button
      type="button"
      onClick={() => setDrawerOpen(true)}
      aria-label="Open menu"
      className="-ml-1 rounded p-1.5 text-navy hover:bg-alabaster md:hidden"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-5 w-5" aria-hidden>
        <path d="M4 6h16M4 12h16M4 18h16" />
      </svg>
    </button>
  );
}

// Keeps the sidebar's width while the menu loads, so the page does not jump.
export function SidebarPlaceholder() {
  const { isSidebarCollapsed } = useShell();
  return <div className={`hidden shrink-0 bg-navy md:block ${isSidebarCollapsed ? "w-16" : "w-60"}`} />;
}
