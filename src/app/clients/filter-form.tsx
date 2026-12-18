"use client";

import type { ReactNode } from "react";

// The filter boxes on the Master Listing. Picking from a list searches at once, and Enter in the Search box searches too,
// so there is no Apply button to find. The hidden button keeps Enter working in every browser.
export function FilterForm({ children }: { children: ReactNode }) {
  return (
    <form
      className="flex flex-wrap items-end gap-3 text-sm"
      onChange={(event) => {
        if ((event.target as HTMLElement).tagName === "SELECT") event.currentTarget.requestSubmit();
      }}>
      {children}
      <button type="submit" className="sr-only">
        Search
      </button>
    </form>
  );
}
