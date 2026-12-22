"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

// Presentation only: groups the existing job cards into seven sections. Every card is still rendered by the server with its own
// forms and permission checks; this only shows one section at a time. Links that point at a card (#documents, #queries and so
// on) open the section that holds it.
export const JOB_TABS = [
  ["overview", "Overview"],
  ["preaudit", "Pre-Audit"],
  ["documents", "Documents & counts"],
  ["progress", "Progress & queries"],
  ["timesheet", "Timesheet"],
  ["tax", "Tax & closing"],
  ["history", "History"],
] as const;
export type JobTab = (typeof JOB_TABS)[number][0];

const Ctx = createContext<{ active: JobTab; showAll: boolean; open: (tab: JobTab) => void }>({ active: "overview", showAll: true, open: () => {} });

const isTab = (v: string | null): v is JobTab => JOB_TABS.some(([id]) => id === v);

export function JobTabs({ showAll, children }: { showAll: boolean; children: ReactNode }) {
  const [active, setActive] = useState<JobTab>("overview");
  const open = useCallback((tab: JobTab) => {
    setActive(tab);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", tab);
    window.history.replaceState(null, "", url);
  }, []);

  useEffect(() => {
    // Opens the section named in the address (?tab=) or the one that holds the card a #link points at.
    function fromAddress() {
      const wanted = new URLSearchParams(window.location.search).get("tab");
      const id = decodeURIComponent(window.location.hash.slice(1));
      const target = id ? document.getElementById(id) : null;
      const holder = target?.closest<HTMLElement>("[data-job-tab]")?.dataset.jobTab ?? null;
      if (isTab(holder)) {
        setActive(holder);
        requestAnimationFrame(() => target?.scrollIntoView({ block: "start" }));
      } else if (isTab(wanted)) setActive(wanted);
    }
    fromAddress();
    window.addEventListener("hashchange", fromAddress);
    return () => window.removeEventListener("hashchange", fromAddress);
  }, []);

  return <Ctx.Provider value={{ active, showAll, open }}>{children}</Ctx.Provider>;
}

export function JobTabBar() {
  const { active, showAll, open } = useContext(Ctx);
  if (showAll) return null;
  return (
    <div role="tablist" aria-label="Job sections" className="flex flex-wrap gap-2 border-b border-line pb-3">
      {JOB_TABS.map(([id, label]) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={`job-tab-${id}`}
          aria-selected={active === id}
          aria-controls={`job-panel-${id}`}
          onClick={() => open(id)}
          className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${active === id ? "border-cobalt bg-cobalt text-white" : "border-line bg-white text-navy hover:bg-alabaster"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function JobPanel({ tab, children }: { tab: JobTab; children: ReactNode }) {
  const { active, showAll } = useContext(Ctx);
  return (
    <div data-job-tab={tab} id={`job-panel-${tab}`} role={showAll ? undefined : "tabpanel"} aria-labelledby={`job-tab-${tab}`} hidden={!showAll && active !== tab} className="flex flex-col gap-8 empty:hidden">
      {children}
    </div>
  );
}
