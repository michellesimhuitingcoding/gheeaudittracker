"use client";

import { useRouter } from "next/navigation";

// Goes to the page the person came from; to `fallback` when this is the first page opened.
export function BackButton({ fallback }: { fallback: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={() => (window.history.length > 1 ? router.back() : router.push(fallback))}
      className="shrink-0 rounded-md border border-line bg-white px-3 py-1 text-sm font-medium text-navy hover:border-cobalt hover:text-cobalt"
    >
      ‹ Back
    </button>
  );
}
