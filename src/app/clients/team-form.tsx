"use client";

import { FieldError, FormMessage } from "@/components/form-message";
import { Card, inputClass, labelClass, primaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { ClientPeopleOptions } from "@/lib/clients/queries";
import type { FormState } from "@/lib/form-state";
import { optionLabel, StaffPicker } from "./staff-picker";

type Team = { managerId: string | null; partnerId: string | null; seniorId: string | null; assignedStaffIds: string[] };

// For Managers and Partners who may assign a client's team but not edit the
// rest of the client.
export function TeamForm({
  action,
  values,
  people,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  values: Team;
  people: ClientPeopleOptions;
}) {
  const [state, onSubmit, pending] = useFormAction(action);
  const selects = [
    { name: "managerId", label: "Manager", options: people.managers, value: values.managerId },
    { name: "partnerId", label: "Partner", options: people.partners, value: values.partnerId },
    { name: "seniorId", label: "Senior", options: people.seniors, value: values.seniorId },
  ] as const;

  return (
    <Card title="Team">
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {selects.map(({ name, label, options, value }) => (
            <label key={name} className={labelClass}>
              {label}
              <select name={name} defaultValue={value ?? ""} className={inputClass}>
                <option value="">Not assigned</option>
                {options.map((person) => (
                  <option key={person.id} value={person.id}>
                    {optionLabel(person)}
                  </option>
                ))}
              </select>
              <FieldError state={state} name={name} />
            </label>
          ))}
        </div>
        <div className="flex flex-col gap-1.5 text-sm font-medium text-navy">
          Assigned staff (on the job or assisting)
          <StaffPicker name="assignedStaffIds" people={people.assignable} selected={values.assignedStaffIds} />
          <FieldError state={state} name="assignedStaffIds" />
        </div>
        <FormMessage state={state} />
        <div className="flex justify-end">
          <button type="submit" disabled={pending} className={primaryButtonClass}>
            {pending ? "Saving…" : "Save team"}
          </button>
        </div>
      </form>
    </Card>
  );
}
