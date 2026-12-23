"use client";

import { clientId } from "@/lib/client-id";
import Link from "next/link";
import { useId, useState } from "react";
import { usePathname } from "next/navigation";
import { submitFeedbackAction } from "@/app/pilot-feedback/actions";
import { useFormAction } from "@/components/use-form-action";
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { CATEGORY_OPTIONS, IMPACT_OPTIONS } from "@/lib/pilot/options";

// "Give Feedback" on every page while pilot mode is on. The page, time, role and build are filled in by the system.
export function PilotFeedbackLauncher({ viewAll }: { viewAll: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="shrink-0 print:hidden">
      {open && <FeedbackForm viewAll={viewAll} close={() => setOpen(false)} />}
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="rounded-md bg-gold px-3 py-1.5 text-sm font-semibold text-navy hover:brightness-95">
        Give Feedback
      </button>
    </div>
  );
}

// A new form gets a new key each time it opens; the same form sent twice (double click, retry) is stored once.
function FeedbackForm({ viewAll, close }: { viewAll: boolean; close: () => void }) {
  const path = usePathname();
  const [key] = useState(() => clientId());
  const [state, onSubmit, pending] = useFormAction(submitFeedbackAction);
  const id = useId();
  const sent = state?.ok === true;
  return (
        <form onSubmit={onSubmit} aria-labelledby={`${id}-t`} className="fixed right-4 top-16 z-40 flex max-h-[calc(100vh-5rem)] w-[min(26rem,calc(100vw-2rem))] flex-col gap-3 overflow-y-auto rounded-lg border border-line bg-white p-4 shadow-lg">
          <h2 id={`${id}-t`} className="text-sm font-semibold text-navy">Give feedback</h2>
          <p className="text-xs text-navy/80">Do not type client names, figures or any real client data.</p>
          <input type="hidden" name="clientKey" value={key} />
          <input type="hidden" name="page" value={path} />
          <label className={labelClass}>Category
            <select name="category" required defaultValue="" className={inputClass}>
              <option value="" disabled>Choose…</option>
              {CATEGORY_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label className={labelClass}>How much did it affect your work?
            <select name="impact" required defaultValue="" className={inputClass}>
              <option value="" disabled>Choose…</option>
              {IMPACT_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label className={labelClass}>What happened?
            <textarea name="whatHappened" required minLength={5} maxLength={1500} rows={3} className={inputClass} />
          </label>
          <label className={labelClass}>What did you expect?
            <textarea name="expected" required minLength={3} maxLength={1500} rows={2} className={inputClass} />
          </label>
          <label className={labelClass}>Ease of use (1 = very hard, 5 = very easy)
            <select name="rating" required defaultValue="" className={inputClass}>
              <option value="" disabled>Choose…</option>
              {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          {state && !state.ok && <p role="alert" className="text-sm font-medium text-red-700">{state.error}</p>}
          {sent && <p role="status" className="text-sm font-medium text-green-700">{state.message}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={pending || sent} className={primaryButtonClass}>{pending ? "Sending…" : "Send feedback"}</button>
            <button type="button" onClick={close} className={secondaryButtonClass}>{sent ? "Close" : "Cancel"}</button>
            <Link href="/pilot-feedback" className="ml-auto text-sm font-semibold text-cobalt underline">{viewAll ? "Open Feedback Centre" : "My feedback"}</Link>
          </div>
        </form>
  );
}
