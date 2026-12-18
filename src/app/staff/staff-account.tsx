"use client";

import { useActionState } from "react";
import { FieldError, FormMessage } from "@/components/form-message";
import { StatusPill } from "@/components/ui";
import type { FormState } from "@/lib/form-state";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

export function ActiveToggle({ action, active }: { action: Action; active: boolean }) {
  const [state, formAction, pending] = useActionState(action, null);

  return (
    <form action={formAction} className="flex flex-col gap-2">
      <p className="flex items-center gap-2 text-sm text-navy">
        Status: <StatusPill tone={active ? "cobalt" : "muted"}>{active ? "Active" : "Inactive"}</StatusPill>
      </p>
      <input type="hidden" name="active" value={String(!active)} />
      <button
        type="submit"
        disabled={pending}
        className="self-start rounded-md border border-line bg-white px-4 py-2 text-sm text-navy hover:bg-alabaster disabled:opacity-50"
      >
        {active ? "Deactivate" : "Reactivate"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}

export function UnlockForm({ action }: { action: () => Promise<FormState> }) {
  const [state, formAction, pending] = useActionState(action, null);

  return (
    <form action={formAction} className="flex flex-col gap-2">
      <p role="status" className="self-start rounded-md border border-gold/40 bg-gold/15 px-3 py-2 text-sm font-medium text-gold-ink">
        Locked after wrong passwords. Only you can unlock it.
      </p>
      <button
        type="submit"
        disabled={pending}
        className="self-start rounded-md bg-cobalt px-4 py-2 text-sm font-semibold text-white hover:bg-navy disabled:opacity-50"
      >
        Unlock account
      </button>
      <FormMessage state={state} />
    </form>
  );
}

export function ResetPasswordForm({ action }: { action: Action }) {
  const [state, formAction, pending] = useActionState(action, null);

  return (
    <form action={formAction} className="flex max-w-md flex-col gap-2">
      <label className="flex flex-col gap-1.5 text-sm font-medium text-navy">
        New password
        <input
          name="password"
          type="password"
          autoComplete="new-password"
          required
          className="rounded-md border border-line bg-white px-3 py-2 text-sm text-navy"
        />
        <FieldError state={state} name="password" />
      </label>
      <button
        type="submit"
        disabled={pending}
        className="self-start rounded-md border border-line bg-white px-4 py-2 text-sm text-navy hover:bg-alabaster disabled:opacity-50"
      >
        Reset password
      </button>
      <FormMessage state={state} />
    </form>
  );
}

export function LastDayForm({ action, lastDay }: { action: Action; lastDay: string }) {
  const [state, formAction, pending] = useActionState(action, null);

  return (
    <form action={formAction} className="flex max-w-md flex-col gap-2">
      <label className="flex flex-col gap-1.5 text-sm font-medium text-navy">
        Last working day (leave blank to clear)
        <input
          name="lastDay"
          type="date"
          defaultValue={lastDay}
          className="rounded-md border border-line bg-white px-3 py-2 text-sm text-navy"
        />
        <FieldError state={state} name="lastDay" />
      </label>
      <p className="text-xs text-navy/60">They are deactivated automatically the day after. Their history is kept.</p>
      <button
        type="submit"
        disabled={pending}
        className="self-start rounded-md border border-line bg-white px-4 py-2 text-sm text-navy hover:bg-alabaster disabled:opacity-50"
      >
        Save last day
      </button>
      <FormMessage state={state} />
    </form>
  );
}
