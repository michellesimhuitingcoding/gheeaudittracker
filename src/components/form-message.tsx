"use client";

import { useEffect, useMemo, useRef } from "react";
import type { FormState } from "@/lib/form-state";

const timeNow = () => new Date().toLocaleTimeString("en-MY", { timeZone: "Asia/Kuala_Lumpur", hour: "2-digit", minute: "2-digit", hour12: true });

// Success is a solid banner with a tick and the time, scrolled into view so it cannot be missed on a long form.
// Problems stay in the navy-and-gold alert style.
export function FormMessage({ state }: { state: FormState }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const savedAt = useMemo(() => (state?.ok ? timeNow() : null), [state]);
  const showing = Boolean(state && (state.ok || state.error));
  useEffect(() => {
    if (showing) ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [state, showing]);

  if (!state) return null;
  if (state.ok) {
    return (
      <p ref={ref} role="status" className="flex items-start gap-2 rounded-md border border-cobalt bg-cobalt px-3 py-2 text-sm font-semibold text-white">
        <span aria-hidden="true" className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white text-xs font-bold text-cobalt">
          ✓
        </span>
        <span>
          {state.message}
          <span className="block text-xs font-normal text-white/90">Saved at {savedAt}</span>
        </span>
      </p>
    );
  }
  if (!state.error) return null;
  return (
    <p ref={ref} role="alert" className="rounded-md border border-navy bg-navy px-3 py-2 text-sm font-medium text-gold">
      {state.error}
    </p>
  );
}

export function FieldError({ state, name }: { state: FormState; name: string }) {
  const messages = state && !state.ok ? state.fieldErrors?.[name] : undefined;
  if (!messages?.length) return null;
  return <p className="text-xs font-semibold text-gold-ink">{messages[0]}</p>;
}
