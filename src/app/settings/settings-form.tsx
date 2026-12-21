"use client";

import { FieldError, FormMessage } from "@/components/form-message";
import { Card, inputClass, labelClass, primaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";
import { FLAG_SETTINGS, NUMBER_SETTINGS, REPEAT_CHOICES, type Settings } from "@/lib/settings/schema";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

export function SettingsForm({ action, settings }: { action: Action; settings: Settings }) {
  const [state, onSubmit, pending] = useFormAction(action);

  const number = (key: keyof typeof NUMBER_SETTINGS) => (
    <label key={key} className={labelClass}>
      {NUMBER_SETTINGS[key].label}
      <input name={key} type="number" min={0} max={NUMBER_SETTINGS[key].max} required defaultValue={settings[key]} className={`${inputClass} !w-28`} />
      <FieldError state={state} name={key} />
    </label>
  );
  const flag = (key: keyof typeof FLAG_SETTINGS) => (
    <label key={key} className="flex items-center gap-2 text-sm text-navy">
      <input name={key} type="checkbox" defaultChecked={settings[key]} /> {FLAG_SETTINGS[key].label}
    </label>
  );

  return (
    <form onSubmit={onSubmit} className="flex max-w-2xl flex-col gap-6">
      <p className="text-sm text-navy/80">For the number settings, 0 switches that reminder off. Notices that someone has to act on are always sent.</p>
      <Card title="Deadlines">
        {number("deadlineFirstDays")}
        {number("deadlineUrgentDays")}
        {flag("overdueNotice")}
        <label className={labelClass}>
          Repeat the overdue reminder
          <select name="overdueEveryDays" defaultValue={settings.overdueEveryDays} className={`${inputClass} !w-48`}>
            {REPEAT_CHOICES.map((choice) => (
              <option key={choice} value={choice}>
                {choice === 0 ? "Never" : choice === 1 ? "Every day" : `Every ${choice} days`}
              </option>
            ))}
          </select>
          <FieldError state={state} name="overdueEveryDays" />
        </label>
        {flag("overdueCopyPartner")}
      </Card>
      <Card title="Work that has gone quiet">
        {number("noUpdateManagerDays")}
        {number("noUpdatePartnerDays")}
        {number("quietDays")}
        {number("quietManagerExtraDays")}
      </Card>
      <Card title="Job Planning">
        {number("openJobsMonthsAhead")}
        {number("planningHorizonMonths")}
      </Card>
      <Card title="Automatic rollover (switched off until a date is set)">
        <p className="text-sm text-navy/80">Leave the date empty and nothing is ever opened automatically. When a date is set, only year ends on or after it are opened, from the saved plan or the standing team. Held periods are listed for the Manager.</p>
        <label className={labelClass}>
          Automatic rollover starts from year ends on or after
          <input name="rolloverActivationDate" type="date" defaultValue={settings.rolloverActivationDate} className={`${inputClass} !w-48`} />
          <FieldError state={state} name="rolloverActivationDate" />
        </label>
        {number("rolloverAuditLeadDays")}
        {number("rolloverTaxLeadDays")}
      </Card>
      <Card title="Calendar">
        {number("otSubmissionDay")}
      </Card>
      <Card title="SSM deadlines">
        {number("ssmAnnualReturnDays")}
        {number("ssmCircularMonths")}
        {number("ssmLodgeDays")}
      </Card>
      <Card title="How and when">
        {flag("popups")}
        {flag("skipNonWorkingDays")}
      </Card>
      <Card title="Backup">{flag("dailyBackup")}</Card>
      <button type="submit" disabled={pending} className={`${primaryButtonClass} self-start`}>
        {pending ? "Saving…" : "Save settings"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}
