"use client";

import { useActionState } from "react";
import { FieldError, FormMessage } from "@/components/form-message";
import { FormSection, inputClass, labelClass, primaryButtonClass } from "@/components/ui";
import type { Role } from "@/generated/prisma/enums";
import { ROLE_LABELS, ROLES } from "@/lib/roles";
import type { FormState } from "@/lib/form-state";

type StaffValues = { staffId: string; name: string; email: string; role: Role; officeExtension: string | null };

export function StaffForm({
  action,
  values,
  submitLabel,
  withPassword = false,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  values?: StaffValues;
  submitLabel: string;
  withPassword?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, null);

  return (
    <form action={formAction} className="flex max-w-4xl flex-col gap-6">
      <FormSection title="Staff details">
        <label className={labelClass}>
          Staff ID
          <input name="staffId" defaultValue={values?.staffId} required className={inputClass} />
          <FieldError state={state} name="staffId" />
        </label>
        <label className={labelClass}>
          Name
          <input name="name" defaultValue={values?.name} required className={inputClass} />
          <FieldError state={state} name="name" />
        </label>
        <label className={labelClass}>
          Email
          <input name="email" type="email" defaultValue={values?.email} required className={inputClass} />
          <FieldError state={state} name="email" />
        </label>
        <label className={labelClass}>
          Role
          <select name="role" defaultValue={values?.role ?? ""} required className={inputClass}>
            <option value="" disabled>
              Choose a role
            </option>
            {ROLES.filter((role) => role !== "AUDIT_ADMIN_MANAGER" || values?.role === role).map((role) => (
              <option key={role} value={role}>
                {ROLE_LABELS[role]}
              </option>
            ))}
          </select>
          <FieldError state={state} name="role" />
        </label>
        <label className={labelClass}>
          Office extension (optional)
          <input name="officeExtension" inputMode="numeric" maxLength={10} defaultValue={values?.officeExtension ?? ""} className={inputClass} />
          <FieldError state={state} name="officeExtension" />
        </label>
        {withPassword && (
          <label className={labelClass}>
            Starting password
            <input name="password" type="password" autoComplete="new-password" required className={inputClass} />
            <FieldError state={state} name="password" />
          </label>
        )}
      </FormSection>
      <FormMessage state={state} />
      <div className="flex justify-end">
        <button type="submit" disabled={pending} className={primaryButtonClass}>
          {pending ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
