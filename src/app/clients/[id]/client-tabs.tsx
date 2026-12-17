"use client";

import { useEffect, useState, type MouseEvent, type ReactNode } from "react";

const JOB_ANCHORS = ["#audit-jobs", "#tax-jobs"];
const ANCHOR_TABS: Record<string, string> = { "#open-jobs": "jobs", "#audit-jobs": "jobs", "#tax-jobs": "jobs", "#remarks": "jobs", "#people": "details" };

// The client page in parts. Every part stays on the page and is only hidden, so half-typed
// changes are still there after looking at another tab.
export function ClientTabs({ above, tabs }: { above: ReactNode; tabs: { key: string; label: string; content: ReactNode }[] }) {
  const [active, setActive] = useState(tabs[0].key);

  // "Open audit job" and "Open tax job" point into the Jobs tab.
  const followAnchor = (event: MouseEvent<HTMLDivElement>) => {
    const link = (event.target as HTMLElement).closest("a");
    if (link && JOB_ANCHORS.includes(link.hash) && link.pathname === window.location.pathname) setActive("jobs");
  };

  // A link from elsewhere straight to a card opens its tab, then lands on it.
  useEffect(() => {
    const go = () => {
      const { hash } = window.location;
      if (ANCHOR_TABS[hash]) setActive(ANCHOR_TABS[hash]);
      if (hash) setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView(), 0);
    };
    go();
    window.addEventListener("hashchange", go);
    return () => window.removeEventListener("hashchange", go);
  }, []);

  return (
    <div className="flex flex-col gap-6" onClickCapture={followAnchor}>
      {above}
      <div role="tablist" aria-label="Client" className="flex flex-wrap gap-2 text-sm">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            id={`tab-${tab.key}`}
            aria-selected={tab.key === active}
            aria-controls={`panel-${tab.key}`}
            onClick={() => setActive(tab.key)}
            className={`rounded-full border px-4 py-1.5 font-medium ${
              tab.key === active ? "border-navy bg-navy text-white" : "border-line bg-white text-navy hover:border-cobalt"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {tabs.map((tab) => (
        <div key={tab.key} role="tabpanel" id={`panel-${tab.key}`} aria-labelledby={`tab-${tab.key}`} hidden={tab.key !== active}>
          {tab.content}
        </div>
      ))}
    </div>
  );
}
