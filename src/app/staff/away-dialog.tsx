"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { FieldError, FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import { MAX_REASON_LENGTH } from "@/lib/away/schema";
import { clearAwayAction, setAwayAction } from "./actions";

export type AwayTarget = { id: string; name: string; from: string; to: string; reason: string };

export function AwayDialog({ target, onClose }: { target: AwayTarget; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [from, setFrom] = useState(target.from);
  const [saved, onSubmit, saving] = useFormAction(setAwayAction.bind(null, target.id));
  const [cleared, clear, clearing] = useActionState(clearAwayAction.bind(null, target.id), null);
  const done = saved?.ok || cleared?.ok;

  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    if (done) onClose();
  }, [done, onClose]);

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="away-title"
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-lg border border-line bg-white p-6 text-navy backdrop:bg-navy/40"
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <h2 id="away-title" className="border-b border-line pb-2 text-sm font-semibold">
          Set {target.name} away
        </h2>
        <div className="grid grid-cols-2 gap-3">
          <label className={labelClass}>
            First day away
            <input
              name="from"
              type="date"
              required
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              className={inputClass}
            />
            <FieldError state={saved} name="from" />
          </label>
          <label className={labelClass}>
            Last day away
            <input name="to" type="date" required min={from} defaultValue={target.to} className={inputClass} />
            <FieldError state={saved} name="to" />
          </label>
        </div>
        <label className={labelClass}>
          Reason
          <input
            name="reason"
            required
            maxLength={MAX_REASON_LENGTH}
            defaultValue={target.reason}
            placeholder="Annual leave"
            className={inputClass}
          />
          <FieldError state={saved} name="reason" />
        </label>
        <FormMessage state={saved?.ok === false ? saved : cleared?.ok === false ? cleared : null} />
        <div className="flex flex-wrap items-center justify-end gap-2">
          {target.from && (
            <button
              type="button"
              disabled={clearing}
              onClick={() => startTransition(() => clear())}
              className={`mr-auto ${secondaryButtonClass}`}
            >
              Clear away dates
            </button>
          )}
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            Cancel
          </button>
          <button type="submit" disabled={saving} className={primaryButtonClass}>
            Save
          </button>
        </div>
      </form>
    </dialog>
  );
}
